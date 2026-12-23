#!/bin/sh
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Adds the borrowed kernel's own parts to the start test's start-up system.
[ "$1" != prereqs ] || exit 0
. /usr/share/initramfs-tools/hook-functions
copy_modules_dir kernel/fs
copy_modules_dir kernel/net
manual_add_modules ext4 virtio_mmio virtio_blk virtio_net
copy_exec /usr/bin/cp /bin/cp
