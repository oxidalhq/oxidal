# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# shellcheck shell=bash disable=SC2154
# Copy the signed start-up programs. The name BOOTX64.EFI starts from any USB
# drive without a start-up entry in the computer. The program that would add
# such an entry (fbx64.efi) is left out on purpose.
mkdir -p "$root/boot/efi/EFI/BOOT"
# Ubuntu names the same signed files differently.
shim=$root/usr/lib/shim/shimx64.efi.signed
keys=$root/usr/lib/shim/mmx64.efi.signed
[ "$RECIPE" != ubuntu ] || { shim=$shim.latest; keys=${keys%.signed}; }
cp "$shim" "$root/boot/efi/EFI/BOOT/BOOTX64.EFI"
cp "$keys" "$root/boot/efi/EFI/BOOT/mmx64.efi"
cp "$root/usr/lib/grub/x86_64-efi-signed/grubx64.efi.signed" "$root/boot/efi/EFI/BOOT/grubx64.efi"
if [ "$RECIPE" = ubuntu ]; then
  # Ubuntu's GRUB looks for its settings in a folder with another name, and its
  # updates would otherwise add a start-up entry to the computer.
  mv "$root/boot/efi/EFI/debian" "$root/boot/efi/EFI/ubuntu"
  # Ubuntu also keeps the links to its newest kernel in /boot.
  sed -i -E 's|^(linux\|initrd) /|&boot/|' "$root/boot/efi/EFI/ubuntu/grub.cfg"
  echo 'grub-efi-amd64 grub2/update_nvram boolean false' | chroot "$root" debconf-set-selections
fi
