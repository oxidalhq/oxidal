#!/bin/sh
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Shows the borrowed kernel's parts to the started system, from memory. The
# image's files stay as they are.
# shellcheck disable=SC2154
[ "$1" != prereqs ] || exit 0
mount -t tmpfs tmpfs "$rootmnt/usr/lib/modules"
cp -a /lib/modules/. "$rootmnt/usr/lib/modules"
