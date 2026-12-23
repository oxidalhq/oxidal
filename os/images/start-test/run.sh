#!/bin/bash
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Runs in the tools container. Starts an image in QEMU and collects the
# results: twice, and a third time with the storage lock where it exists. The
# image is read-only; all changes go to a temporary disk.
#
# /image.img  the image, read-only     /start-test  this folder, read-only
# /out        results and console logs
set -euo pipefail
: "${SYSTEM:?}" "${START_SECONDS:?}"
disk=/tmp/disk.qcow2
test_disk=/tmp/test.img
# Larger than the image, as a real card or drive is.
qemu-img create -q -f qcow2 -b /image.img -F raw "$disk" 16G

truncate -s 16M "$test_disk"
mkfs.vfat -n OXIDALTEST "$test_disk" > /dev/null
mcopy -i "$test_disk" /start-test/inside.sh ::inside.sh
unit='[Service]
ExecStart=/bin/sh -c "mkdir -p /run/oxidal-test && mount /dev/disk/by-label/OXIDALTEST /run/oxidal-test && exec bash /run/oxidal-test/inside.sh"
StandardOutput=journal+console
'
wants='[Unit]
Wants=oxidal-test.service
'
unit=$(printf %s "$unit" | base64 -w0)
wants=$(printf %s "$wants" | base64 -w0)

fast=()
options=(-m 2048 -smp 4 -nographic -no-reboot)
if [ -e /dev/kvm ]; then fast=(-accel kvm -cpu host); fi
case $SYSTEM in
  pi5)
    [ ${#fast[@]} -gt 0 ] || fast=(-accel tcg,thread=multi -cpu cortex-a76)
    machine=(qemu-system-aarch64 -machine virt,gic-version=3 "${fast[@]}" "${options[@]}")
    start=$(sfdisk --json /image.img | grep -m 1 -o '"start": *[0-9]*' | tr -dc 0-9)
    boot=/image.img@@$((start * 512))
    for file in kernel_2712.img initramfs_2712 cmdline.txt; do mcopy -n -i "$boot" "::$file" /tmp/; done

    # QEMU has no Pi 5, and the Pi kernel has no support for QEMU's drives. So
    # the image's own kernel only has to reach its start-up system.
    echo "The image's own kernel"
    timeout 600 "${machine[@]}" -kernel /tmp/kernel_2712.img -initrd /tmp/initramfs_2712 \
      -append "console=ttyAMA0 root=PARTUUID=none rootdelay=1 panic=1" < /dev/null > /out/console-kernel.log 2>&1
    grep -q 'Begin: Mounting root file system' /out/console-kernel.log

    # Debian's kernel then starts the system from the image's start-up line.
    release=$(basename /lib/modules/*)
    install -m 0755 /start-test/modules-hook.sh /etc/initramfs-tools/hooks/oxidal-test
    install -m 0755 /start-test/modules-mount.sh /etc/initramfs-tools/scripts/local-bottom/oxidal-test
    mkinitramfs -o /tmp/initrd "$release"
    line="$(< /tmp/cmdline.txt) console=ttyAMA0 systemd.set_credential_binary=systemd.extra-unit.oxidal-test.service:$unit systemd.set_credential_binary=systemd.unit-dropin.multi-user.target:$wants"
    [ "${#line}" -lt 2048 ] || { echo 'The start-up line is too long' >&2; exit 1; }
    qemu=("${machine[@]}" -kernel "/boot/vmlinuz-$release" -initrd /tmp/initrd -append "$line"
      -drive "if=none,id=system,file=$disk,format=qcow2" -device virtio-blk-device,drive=system
      -drive "if=none,id=test,file=$test_disk,format=raw" -device virtio-blk-device,drive=test
      -netdev user,id=net -device virtio-net-device,netdev=net)
    ;;
  *)
    # The whole way from a USB drive: UEFI with Secure Boot, shim, GRUB, kernel.
    cp /usr/share/OVMF/OVMF_VARS_4M.ms.fd /tmp/vars.fd
    [ ${#fast[@]} -gt 0 ] || fast=(-accel tcg,thread=multi -cpu max)
    qemu=(qemu-system-x86_64 -machine q35,smm=on "${fast[@]}" "${options[@]}"
      -global driver=cfi.pflash01,property=secure,value=on
      -drive "if=pflash,format=raw,unit=0,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.secboot.fd"
      -drive "if=pflash,format=raw,unit=1,file=/tmp/vars.fd"
      -smbios "type=11,value=io.systemd.credential.binary:systemd.extra-unit.oxidal-test.service=$unit"
      -smbios "type=11,value=io.systemd.credential.binary:systemd.unit-dropin.multi-user.target=$wants"
      -device qemu-xhci
      -drive "if=none,id=system,file=$disk,format=qcow2" -device usb-storage,drive=system,bootindex=1
      -drive "if=none,id=test,file=$test_disk,format=raw" -device virtio-blk-pci,drive=test
      -netdev user,id=net -device virtio-net-pci,netdev=net)
    ;;
esac
starts=(1 2)
[ "$SYSTEM" != pi5 ] || starts+=(3)
for number in "${starts[@]}"; do
  if [ "$number" = 3 ]; then
    # The same change the device makes to its start-up line in Locked mode.
    line=${line/ rw oxidal.storage=unlocked/ ro systemd.volatile=state oxidal.storage=locked}
    for index in "${!qemu[@]}"; do
      [ "${qemu[index]}" != -append ] || qemu[index + 1]=$line
    done
  fi
  echo "Start $number of ${#starts[@]}"
  begun=$SECONDS
  timeout "$START_SECONDS" "${qemu[@]}" < /dev/null > "/out/console-$number.log" 2>&1 || {
    echo "Start $number did not end by itself. See console-$number.log." >&2
    exit 1
  }
  echo "Start $number took $((SECONDS - begun)) seconds"
  mcopy -n -i "$test_disk" "::result-$number.txt" /out/
  mcopy -n -i "$test_disk" "::journal-$number.txt" /out/ 2> /dev/null || true
done
