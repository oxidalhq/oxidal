#!/bin/bash
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Runs before each package test, inside the same container and shell.
set -eu
export DEBIAN_FRONTEND=noninteractive
# shellcheck disable=SC2034
commit=$1
site=http://127.0.0.1:3210
step() { step=$1; echo "- $1"; }
# shellcheck disable=SC2329
fail() {
  echo "Failed at: $step. $1" >&2
  journalctl -u 'oxidal*' -u nginx -n 40 --no-pager >&2 || true
  exit 1
}
trap '[ $? = 0 ] || echo "Stopped at: $step" >&2' EXIT
health() { curl -fsS --max-time 5 "$site/api/v1/health"; }
install() { apt-get install -y --no-install-recommends --allow-downgrades "$1" > /tmp/apt.log 2>&1; }

step 'wait for the system'
for _ in $(seq 60); do
  systemctl list-units > /dev/null 2>&1 && break
  sleep 1
done
apt-get update > /tmp/apt.log 2>&1 || { tail -5 /tmp/apt.log >&2; exit 1; }
