#!/bin/bash
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Tests oxidal-appliance and its first start. A container has no radio, boot
# partition or start-up picture, so those need a real device. Started by
# package_test.rs, after package_test_common.sh.
# shellcheck disable=SC2154
hotspot=/etc/NetworkManager/system-connections/oxidal.nmconnection
list=/var/lib/oxidal-appliance/oxidal-passwords.txt

step 'refuse an ordinary computer'
install /oxidal.deb || { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
if apt-get install -y --no-install-recommends /oxidal-web.deb /oxidal-appliance.deb > /tmp/apt.log 2>&1; then
  fail 'It installed anyway.'
fi
grep -q 'only for Oxidal OS' /tmp/apt.log || { tail -30 /tmp/apt.log >&2; fail 'The message is missing.'; }
apt-get purge -y oxidal oxidal-web oxidal-appliance > /tmp/apt.log 2>&1 || true

step 'install while an image is being built'
mkdir -p /usr/lib/oxidal-os
echo 'test' > /usr/lib/oxidal-os/release
# An empty /run looks like an image build: no service manager runs there.
unshare --mount sh -c 'mount -t tmpfs tmpfs /run && exec apt-get install -y --no-install-recommends \
  /oxidal.deb /oxidal-web.deb /oxidal-appliance.deb' > /tmp/apt.log 2>&1 ||
  { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
for path in /var/lib/oxidal-web /var/lib/oxidal-appliance "$hotspot"; do
  [ ! -e "$path" ] || fail "$path was made before the first start."
done
passwd -S oxidal-admin | grep -q ' L ' || fail 'The administrator has a password in the image.'
[ "$(readlink -f /etc/systemd/system/oxidal-packs.service)" = /dev/null ] || fail 'The smaller root service is not masked.'
for unit in oxidald oxidal-web oxidal-first-start oxidal-regdomain oxidal-device oxidal-debug \
  oxidal-terminal oxidal-admin-terminal; do
  systemctl is-enabled --quiet "$unit.service" || fail "$unit does not start at boot."
done
if grep -rIlE 'PRIVATE KEY|^psk=.+[a-z0-9]{4}$' /etc/oxidal /etc/NetworkManager /usr/share/oxidal* /usr/lib/oxidal*; then
  fail 'A secret is in the package.'
fi

step 'first start'
systemctl daemon-reload
systemd-analyze verify /usr/lib/systemd/system/oxidal*.service > /tmp/verify.log 2>&1 ||
  { cat /tmp/verify.log >&2; fail 'A service file has a mistake.'; }
apt-get install -y --no-install-recommends openssh-server > /tmp/apt.log 2>&1 || fail 'apt stopped.'
rm /etc/ssh/ssh_host_*
# An image leaves this off, because nginx would wait for a network at every start.
systemctl mask --quiet NetworkManager-wait-online.service
systemctl start oxidal-first-start.service || fail 'It stopped.'
systemctl start nginx.service NetworkManager.service oxidal-device.service oxidal-debug.service \
  oxidal-terminal.service oxidal-admin-terminal.service oxidald.service
systemctl is-active --quiet oxidal-device.service || fail 'The device service is not running.'
grep -qE '^ssid=Oxidal-[0-9a-f]{6}$' "$hotspot" || fail 'The hotspot has no name.'
grep -qE '^psk=([a-z2-9]{4}-){4}[a-z2-9]{4}$' "$hotspot" || fail 'The hotspot has no password.'
[ "$(stat -c %a "$hotspot")" = 600 ] || fail 'The hotspot file is open.'
nmcli -g NAME connection show | grep -qx oxidal-hotspot || fail 'NetworkManager does not accept the hotspot.'
passwd -S oxidal-admin | grep -q ' P ' || fail 'The administrator has no password.'
ls /etc/ssh/ssh_host_*_key > /dev/null || fail 'There are no SSH host keys.'
[ "$(stat -c %a "$list")" = 600 ] || fail 'The password list is open.'
script -qc 'agetty --show-issue' /dev/null | grep -qF "$(sed -n 's/^psk=//p' "$hotspot")" || fail 'The screen does not show the passwords.'
while read -r secret; do
  if journalctl --no-pager | grep -qF "$secret"; then fail 'A password is in the log.'; fi
done < <(grep -oE '([a-z2-9]{4}-){4}[a-z2-9]{4}' "$list")

step 'answer on the ordinary HTTPS port'
password=$(sed -n 's/^Password: //p' <(oxidal-web password))
for _ in $(seq 60); do health > /dev/null 2>&1 && break; sleep 1; done
for name in oxidal.local 10.42.0.1; do
  status=$(curl -sS --max-time 10 -o /tmp/answer -w '%{http_code}' --cacert /var/lib/oxidal-web/public/ca.crt \
    --resolve "$name:443:127.0.0.1" -u "oxidal:$password" "https://$name/api/v1/health")
  [ "$status" = 200 ] || fail "$name answered $status."
done
grep -q "$commit" /tmp/answer || fail 'Another program answered.'
grep -q '"hotspot_download":"/certificate.crt"' /var/lib/oxidal-web/public/certificate.json || fail 'The hotspot download is missing.'
[ -s /usr/share/oxidal/public/ca.crt ] || fail 'The hotspot page has no certificate.'
systemctl show -p Environment oxidald.service | grep -q OXIDAL_DEBUG_SOCKET || fail 'The device settings are not in use.'
if systemctl is-active --quiet oxidal-packs.service; then fail 'The smaller root service is running.'; fi

step 'later starts keep every password'
before=$(sha256sum "$hotspot" "$list" /etc/shadow /var/lib/oxidal-web/private/*)
systemctl restart oxidal-web.service oxidal-first-start.service
[ "$before" = "$(sha256sum "$hotspot" "$list" /etc/shadow /var/lib/oxidal-web/private/*)" ] || fail 'A password changed.'

step 'write the list to the boot partition, then hide it'
mkdir -p /boot/firmware
mount -t tmpfs tmpfs /boot/firmware
rm /var/lib/oxidal-appliance/given
systemctl restart oxidal-first-start.service
cmp /boot/firmware/oxidal-passwords.txt "$list" || fail 'The list is not on the boot partition.'
[ -e /run/issue.d/95-oxidal-passwords.issue ] || fail 'The screen does not show the passwords.'
rm /boot/firmware/oxidal-passwords.txt
systemctl restart oxidal-first-start.service
[ ! -e /boot/firmware/oxidal-passwords.txt ] || fail 'The list came back.'
[ ! -e /run/issue.d/95-oxidal-passwords.issue ] || fail 'The screen still shows the passwords.'

step 'upgrade together'
for name in oxidal oxidal-web oxidal-appliance; do
  dpkg-deb -R "/$name.deb" "/tmp/$name"
  version=$(dpkg-deb -f "/$name.deb" Version)
  sed -i "s/$version/$version+next1/g" "/tmp/$name/DEBIAN/control"
  dpkg-deb -b "/tmp/$name" "/tmp/$name.deb" > /dev/null
done
before=$(sha256sum "$hotspot" /var/lib/oxidal-web/private/*)
apt-get install -y --no-install-recommends /tmp/oxidal{,-web,-appliance}.deb > /tmp/apt.log 2>&1 ||
  { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
[ "$before" = "$(sha256sum "$hotspot" /var/lib/oxidal-web/private/*)" ] || fail 'A password changed.'
systemctl is-active --quiet oxidal-device.service || fail 'The device service is not running.'
health > /dev/null || fail 'Oxidal is not running.'

step 'remove and purge'
apt-get purge -y oxidal-appliance > /tmp/apt.log 2>&1 || fail 'apt stopped.'
for path in /var/lib/oxidal-appliance /var/lib/oxidal-device "$hotspot" /etc/systemd/system/oxidal-packs.service; do
  [ ! -e "$path" ] || fail "$path is still there."
done
dpkg --audit | grep -q . && fail 'dpkg reports a broken package.'
exit 0
