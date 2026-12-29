#!/bin/bash
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Runs in the tools container. Makes a system from the chosen packages, writes
# lists of what it holds, then packs it as an image file. The Rust command
# checks the lists before it keeps the image. See os/images/README.md.
#
# /recipe  os/images, read-only       /debs  Oxidal's packages, read-only
# /cache   downloaded packages        /out   the lists and the image
set -euo pipefail
shopt -s nullglob
: "${RECIPE:?}" "${LAYOUT:?}" "${ARCH:?}" "${SUITE:?}" "${BOOT_FOLDER:?}" "${CHOSEN:?}" "${VERSION:?}"
root=/work/root
work=/work
mkdir -p "$work" /cache/partial
# Under Docker's processor emulation apt uses file numbers above 9, which this
# container's own sh cannot read.
ln -sf bash /bin/sh

boot=$(cat /proc/sys/kernel/random/uuid)
system=$(cat /proc/sys/kernel/random/uuid)
data=$(cat /proc/sys/kernel/random/uuid)

# Our own files go in before most packages, because the start-up image needs
# fstab and oxidal-appliance needs the marker.
files=$work/files
mkdir -p "$files"
cp -r --no-preserve=mode,ownership /recipe/common/files/. "$files"
cp -r --no-preserve=mode,ownership "/recipe/$LAYOUT/files/." "$files"
find "$files" -name '*.license' -delete
tmp_size=256M
if [ "$LAYOUT" = pi5 ]; then tmp_size=2G; fi
echo oxidal > "$files/etc/hostname"
mkdir -p "$files/usr/lib/oxidal-os" "$files/usr/lib/repart.d" "$files/usr/lib/systemd/system-preset"
cat > "$files/usr/lib/oxidal-os/release" << END
NAME="Oxidal OS"
VERSION="$VERSION"
SYSTEM="$RECIPE"
END
cp /out/services.preset "$files/usr/lib/systemd/system-preset/00-oxidal-os.preset"
# On the device these only describe the sizes, so the last partition can grow.
for file in "/recipe/$LAYOUT"/partitions/*.conf; do
  grep -vE '^(Format|CopyFiles|ExcludeFiles|SizeMinBytes|Flags)=' "$file" > "$files/usr/lib/repart.d/${file##*/}"
done
grep -rlE '@(BOOT|BOOT_FOLDER|SYSTEM|DATA|TMP_SIZE)@' "$files" | xargs sed -i \
  -e "s|@TMP_SIZE@|$tmp_size|g" -e "s|@BOOT@|$boot|g" -e "s|@BOOT_FOLDER@|$BOOT_FOLDER|g" -e "s|@SYSTEM@|$system|g" -e "s|@DATA@|$data|g"

mkdir -p "$work/debs"
for file in /debs/*.deb; do
  dpkg-deb --contents "$file" > /dev/null
  cp "$file" "$work/debs"
done
(cd "$work/debs" && apt-ftparchive packages . > Packages)
cp "/recipe/$RECIPE/sources.list" "$work/oxidal-os.list"
echo "deb [trusted=yes] copy://$work/debs ./" > "$work/built-here.list"

preferences=("$files"/etc/apt/preferences.d/*)
mmdebstrap --mode=root --variant=minbase --architectures="$ARCH" \
  --aptopt='APT::Install-Recommends "false"' \
  --dpkgopt='path-exclude=/usr/share/man/*' \
  --dpkgopt='path-exclude=/usr/share/info/*' \
  --dpkgopt='path-exclude=/usr/share/lintian/*' \
  --dpkgopt='path-exclude=/usr/share/locale/*' \
  --dpkgopt='path-include=/usr/share/locale/locale.alias' \
  --dpkgopt='path-exclude=/usr/share/doc/*' \
  --dpkgopt='path-include=/usr/share/doc/*/copyright*' \
  --setup-hook='mkdir -p "$1/etc/apt/preferences.d" "$1/var/cache/apt/archives"' \
  ${preferences:+--setup-hook="cp ${preferences[*]} \"\$1/etc/apt/preferences.d\""} \
  --setup-hook='find /cache -maxdepth 1 -name "*.deb" -exec cp -t "$1/var/cache/apt/archives" {} +' \
  --essential-hook="cp -r $files/. \"\$1\"" \
  --customize-hook='cp -n "$1"/var/cache/apt/archives/*.deb /cache || true' \
  --customize-hook='rm "$1/etc/apt/sources.list.d/"*built-here.list' \
  --include="$CHOSEN" \
  "$SUITE" "$root" "$work/oxidal-os.list" "$work/built-here.list"

# Only listed services start. The first pass clears what packages turned on.
chroot "$root" systemctl preset-all
while read -r unit; do chroot "$root" systemctl mask "$unit"; done < /out/masked

# NetworkManager keeps the current name servers in memory, so a locked system
# partition does not matter.
ln -sfn ../run/NetworkManager/resolv.conf "$root/etc/resolv.conf"
echo 'LANG=C.UTF-8' > "$root/etc/default/locale"
sed -i 's/^LOGIN_TIMEOUT[[:space:]].*/LOGIN_TIMEOUT 180/' "$root/etc/login.defs"

# Every device makes its own identity when it first starts.
: > "$root/etc/machine-id"
rm -f "$root"/etc/ssh/ssh_host_*_key* "$root"/var/lib/dbus/machine-id \
  "$root"/var/lib/systemd/{random-seed,credential.secret} "$root"/etc/{passwd,shadow,group,gshadow}- \
  "$root"/var/lib/NetworkManager/secret_key
install -d -m 0700 "$root/var/lib/oxidal-system-connections"
if [ "$LAYOUT" = pi5 ] && chroot "$root" id oxidal-admin >/dev/null 2>&1; then
  chroot "$root" install -d -m 0700 -o oxidal-admin -g oxidal-admin /var/lib/oxidal-bulk/oxidal-admin
  admin_home=$(chroot "$root" getent passwd oxidal-admin | cut -d: -f6)
  chroot "$root" ln -sT /var/lib/oxidal-bulk/oxidal-admin "${admin_home:?}/Bulk"
fi
rm -rf "$root"/var/log/{apt,*.log} "$root"/var/cache/{ldconfig,debconf/*-old} "$root"/{tmp,var/tmp}/* "$root"/run/*

if [ -e "/recipe/$LAYOUT/boot-files.sh" ]; then . "/recipe/$LAYOUT/boot-files.sh"; fi

# The lists the Rust command checks.
query() { dpkg-query --admindir="$root/var/lib/dpkg" -W -f "$1"; }
query '${db:Status-Status}\t${Package}\t${Version}\t${Architecture}\t${source:Package}\t${source:Version}\t${Installed-Size}\n' > /out/packages.tsv
query '${Package}\t${Priority}\t${Essential}\t${Pre-Depends}, ${Depends}\t${Provides}\t${binary:Synopsis}\n' > /out/dependencies.tsv
chroot "$root" systemctl list-unit-files --no-legend --no-pager > /out/units.txt
while read -r package; do
  if [ ! -s "$root/usr/share/doc/$package/copyright" ]; then echo "$package"; fi
done < <(query '${Package}\n') > /out/no-licence.txt
{
  grep -rIlE -e '-----BEGIN ([A-Z]+ )?PRIVATE KEY-----' "$root/etc" "$root/var" "$root/usr/lib" "$root/usr/share" "$root/opt" "$root/home" "$root/root" "$root/boot" || true
  awk -F: '$2 !~ /^[!*]/ { print "password for " $1 }' "$root/etc/shadow"
  find "$root/etc/NetworkManager/system-connections" "$root/var/lib/oxidal-system-connections" \
    "$root/var/lib/oxidal-web" "$root/var/lib/oxidal-appliance" "$root/var/lib/oxidal" -type f 2> /dev/null || true
  find "$root" -xdev \( -name authorized_keys -o -name 'ssh_host_*' -o -name '*.htpasswd' -o -name 'oxidal-passwords*' \)
  if [ -s "$root/etc/machine-id" ] || [ -e "$root/var/lib/dbus/machine-id" ]; then echo 'machine identity'; fi
} | sed "s|^$root||" > /out/identity.txt
find "$root" -xdev \( -name 'python*' -path '*/bin/*' -o -name 'libpython*' \) | sed "s|^$root||" > /out/python.txt
du -sm --apparent-size "$root" | cut -f1 > /out/megabytes

if [ "$LAYOUT" = pc ]; then
  # See pc/partitions/20-system.conf. These are hard links, not second copies.
  mkdir -p "$root/boot/.system/efi"
  find "$root/boot" -mindepth 1 -maxdepth 1 ! -type d -exec cp -Pl -t "$root/boot/.system" {} +
fi

# Pack the system. systemd-repart works on this one new file, without a drive.
definitions=$work/partitions
mkdir -p "$definitions"
for file in "/recipe/$LAYOUT"/partitions/*.conf; do
  case $file in
    */10-*) id=$boot ;;
    */20-*) id=$system ;;
    */30-*) id=$data ;;
  esac
  { cat "$file"; echo "UUID=$id"; } > "$definitions/${file##*/}"
done
# Cards and USB drives have 512-byte sectors. Start-up firmware cannot read a
# partition formatted with systemd-repart's usual 4096.
SYSTEMD_REPART_MKFS_OPTIONS_VFAT='-F 32' systemd-repart --offline=yes --sector-size=512 --empty=create --size=auto --dry-run=no \
  --seed=random --definitions="$definitions" --copy-source="$root" /out/image.partial
sfdisk --verify /out/image.partial
sfdisk --list /out/image.partial
sector_bytes=$(od -An -t u2 -j $((2048 * 512 + 11)) -N 2 /out/image.partial | tr -d ' ')
if [ "$sector_bytes" != 512 ]; then
  echo "The start-up partition has $sector_bytes-byte sectors, not 512." >&2
  exit 1
fi
# Every kernel file must have reached the system partition.
offset=$(($(sfdisk --list --output start /out/image.partial | tail -n 2 | head -n 1) * 512))
for file in "$root"/boot/{vmlinuz,initrd.img}-*; do
  details=$(debugfs -R "stat /boot/${file##*/}" "/out/image.partial?offset=$offset" 2>&1)
  expected=$(stat -c %s "$file")
  if ! grep -q "Size: $expected\$" <<< "$details"; then
    echo "${file##*/} on the system partition is not the packaged file of $expected bytes:" >&2
    echo "$details" >&2
    exit 1
  fi
done
# And GRUB must find them under the names in its settings.
if [ "$LAYOUT" = pc ]; then
  for link in $(sed -nE 's/^(linux|initrd) ([^ ]+).*/\2/p' "$root"/boot/efi/EFI/*/grub.cfg); do
    if ! debugfs -R "stat $link" "/out/image.partial?offset=$offset" 2> /dev/null | grep -q 'Type: symlink'; then
      echo "GRUB would not find $link." >&2
      exit 1
    fi
  done
fi
