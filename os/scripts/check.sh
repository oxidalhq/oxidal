#!/bin/sh
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

set -eu
cd "$(dirname "$0")/../.."
shellcheck os/scripts/check.sh .githooks/*
shfmt -d os/scripts/check.sh .githooks/*
python3 -m unittest discover -s os/tests -v
python3 os/scripts/provision.py --check-manifest >/dev/null
