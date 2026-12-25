#!/bin/bash
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Runs inside a disposable container with systemd. Started by package_test.rs,
# after package_test_common.sh.
# shellcheck disable=SC2154
step 'refuse a device made from an Oxidal OS image'
touch /etc/systemd/system/oxidald.service
if install /oxidal.deb; then fail 'It installed anyway.'; fi
rm /etc/systemd/system/oxidald.service
apt-get purge -y oxidal > /tmp/apt.log 2>&1 || true

step 'install'
install /oxidal.deb || { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
health | grep -q "$commit" || fail 'The daemon names a different source commit.'
systemctl is-enabled --quiet oxidald.service || fail 'It does not start at boot.'
systemctl is-active --quiet oxidal-packs.service || fail 'The effect-pack installer is not running.'
[ -S /run/oxidal-device/control.sock ] || fail 'The effect-pack socket is missing.'
curl -fsS "$site/api/v1/packs" | grep -q '"available":true' || fail 'The effect-pack installer does not answer.'
curl -fsS "$site/" | grep -q '<html' || fail 'The interface did not load.'
for file in /opt/oxidal/bin/* /opt/oxidal/lib/*.so /opt/oxidal/lv2/*/*.so; do
  if ldd "$file" | grep 'not found'; then fail "$file needs a missing library."; fi
done
curl -fsS --max-time 60 "$site/api/v1/plugins/lv2?sample_rate=48000" |
  grep -q 'urn:oxidal:plugin:bloom#stereo' || fail 'The effects did not load.'
if curl -fsS --max-time 3 "http://$(hostname -i | cut -d' ' -f1):3210/" > /dev/null 2>&1; then
  fail 'Other computers can reach it.'
fi

step 'upgrade and keep the library'
echo kept > /var/lib/oxidal/test-file
dpkg-deb -R /oxidal.deb /tmp/next
version=$(dpkg-deb -f /oxidal.deb Version)
sed -i "s/^Version: .*/Version: $version+next1/" /tmp/next/DEBIAN/control
dpkg-deb -b /tmp/next /tmp/next1.deb > /dev/null
install /tmp/next1.deb || { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
health > /dev/null || fail 'The new version is not running.'
grep -q kept /var/lib/oxidal/test-file || fail 'The library changed.'
[ ! -e /opt/oxidal.previous ] || fail 'The previous version was left behind.'

step 'restore the previous version when an upgrade does not start'
sed -i "s/^Version: .*/Version: $version+next2/" /tmp/next/DEBIAN/control
printf '#!/bin/sh\nexit 1\n' > /tmp/next/opt/oxidal/bin/oxidald
dpkg-deb -b /tmp/next /tmp/next2.deb > /dev/null
if install /tmp/next2.deb; then fail 'apt reported success.'; fi
grep -q 'The previous version is back' /tmp/apt.log || fail 'The message is missing.'
health | grep -q "$commit" || fail 'The previous version is not running.'
grep -q kept /var/lib/oxidal/test-file || fail 'The library changed.'

step 'upgrade again after a restore'
sed -i "s/^Version: .*/Version: $version+next3/" /tmp/next/DEBIAN/control
dpkg-deb --fsys-tarfile /oxidal.deb | tar -xf - -C /tmp/next ./opt/oxidal/bin/oxidald
dpkg-deb -b /tmp/next /tmp/next3.deb > /dev/null
install /tmp/next3.deb || { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
health > /dev/null || fail 'The new version is not running.'
dpkg --audit | grep -q . && fail 'dpkg reports a broken package.'

step 'remove and keep the library'
apt-get remove -y oxidal > /tmp/apt.log 2>&1 || fail 'apt stopped.'
grep -q 'still in /var/lib/oxidal' /tmp/apt.log || fail 'The message is missing.'
grep -q kept /var/lib/oxidal/test-file || fail 'The library is gone.'
if health > /dev/null 2>&1; then fail 'It is still running.'; fi

step 'install again after a removal'
install /oxidal.deb || { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
health > /dev/null || fail 'It is not running.'
systemctl is-enabled --quiet oxidald.service || fail 'It does not start at boot.'
grep -q kept /var/lib/oxidal/test-file || fail 'The library is gone.'

step 'purge'
apt-get purge -y oxidal > /tmp/apt.log 2>&1 || fail 'apt stopped.'
for path in /var/lib/oxidal /var/lib/private/oxidal /opt/oxidal; do
  [ ! -e "$path" ] || fail "$path is still there."
done

step 'install on a desktop without starting'
touch /etc/systemd/system/display-manager.service
install /oxidal.deb || { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
if systemctl is-enabled --quiet oxidald.service; then fail 'It starts at boot.'; fi
if systemctl is-active --quiet oxidald.service; then fail 'It started by itself.'; fi
if systemctl is-active --quiet oxidal-packs.service; then fail 'The root service started by itself.'; fi
oxidal > /dev/null || fail 'The menu command did not start it.'
curl -fsS --retry 30 --retry-delay 1 --retry-connrefused "$site/api/v1/health" > /dev/null 2>&1 ||
  fail 'It did not start from the menu.'
