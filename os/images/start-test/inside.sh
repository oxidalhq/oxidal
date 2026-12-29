#!/bin/bash
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Runs inside the started system, from a separate test disk. Writes one
# "name=value" line for each result, then switches the system off.
set -uo pipefail
here=/run/oxidal-test
start=1
while [ -e "$here/result-$start.txt" ]; do start=$((start + 1)); done
result=$here/result-$start.txt
say() { echo "$1=$2" | tee -a "$result"; }

api() { # method, path, body
  exec 3<> /dev/tcp/127.0.0.1/3210 || return 1
  printf '%s /api/v1/%s HTTP/1.0\r\nHost: 127.0.0.1:3210\r\nContent-Type: application/json\r\nContent-Length: %s\r\n\r\n%s' \
    "$1" "$2" "${#3}" "$3" >&3
  timeout 20 cat <&3
  exec 3>&-
}
# The first line of the reply holds the status.
web() { # header
  printf 'GET /api/v1/health HTTP/1.1\r\nHost: oxidal.local\r\nConnection: close\r\n%s\r\n' "$1" |
    timeout 40 openssl s_client -quiet -connect 127.0.0.1:443 -servername oxidal.local \
      -CAfile /var/lib/oxidal-web/public/ca.crt -verify_hostname oxidal.local -verify_return_error 2> /dev/null |
    sed -n '1s/.* \([0-9][0-9][0-9]\).*/\1/p'
}

# Units are still starting while this runs.
say state "$(timeout 400 systemctl is-system-running --wait)"
for _ in $(seq 60); do
  health=$(api GET health '' 2> /dev/null | tail -n 1)
  [ -z "$health" ] || break
  sleep 2
done
say health "$health"
say failed "$(systemctl --failed --plain --no-legend | cut -d' ' -f1 | tr '\n' ' ')"
say running "$(systemctl list-units --type=service --state=running --plain --no-legend | cut -d' ' -f1 | tr '\n' ' ')"
say timers "$(systemctl list-timers --all --plain --no-legend | grep -o '[^ ]*\.timer' | tr '\n' ' ')"
say disk_mb "$(($(cat "/sys/class/block/$(lsblk -no PKNAME "$(findmnt -no SOURCE /)")/size") / 2048))"
say system_mb "$(lsblk -bndo SIZE "$(findmnt -no SOURCE /)" | awk '{print int($1 / 1048576)}')"
say system_free_mb "$(df --output=avail -BM / | tail -n 1 | tr -dc 0-9)"
say tmp_mb "$(df --output=size -BM /tmp | tail -n 1 | tr -dc 0-9)"
admin_home=$(getent passwd oxidal-admin | cut -d: -f6)
bulk="$admin_home/Bulk"
if [ -n "$admin_home" ] && [ -d "$bulk" ] && [ "$(stat -c %d "$bulk/")" = "$(stat -c %d /var/lib)" ]; then
  say bulk "$(stat -c '%U:%a' "$bulk/")"
fi
say data_mb "$(df --output=size -BM /var/lib | tail -n 1 | tr -dc 0-9)"
say system_used_mb "$(df --output=used -BM / | tail -n 1 | tr -dc 0-9)"
say memory_used_mb "$(free -m | awk '/^Mem:/ { print $3 }')"
say machine "$(sha256sum /etc/machine-id | cut -c1-16)"
say ssh_key "$(ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub 2> /dev/null | cut -d' ' -f2)"
say without_sign_in "$(web '')"
say with_sign_in "$(web "Authorization: Basic $(printf 'oxidal:%s' "$(cat /var/lib/oxidal-web/private/password)" | base64 -w0)"$'\r\n')"
say certificate "$(openssl x509 -in /var/lib/oxidal-web/public/ca.crt -noout -fingerprint -sha256 2> /dev/null | cut -d= -f2)"
say password_list "$(find /boot/firmware /boot/efi -name 'oxidal-passwords.txt' 2> /dev/null)"
say secure_boot "$(od -An -t u1 -j4 -N1 /sys/firmware/efi/efivars/SecureBoot-* 2> /dev/null | tr -d ' ')"
say system_partition "$(findmnt -no OPTIONS / | cut -d, -f1)"
say kernel "$(uname -r)"
if [ "$start" = 1 ]; then
  api PUT setup '{"step":"audio","done":["wifi"],"skipped":["effects"],"finished":false}' > /dev/null
fi
say saved "$(api GET setup '' | tail -n 1)"
if [ -n "$(systemctl --failed --plain --no-legend)" ] || [ -z "$health" ]; then
  journalctl -b --no-pager -p warning -n 200 > "$here/journal-$start.txt"
fi
say finished yes
sync -f "$result"
systemctl poweroff
