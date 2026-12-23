#!/bin/bash
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Tests oxidal-web beside an existing nginx website. Started by package_test.rs,
# after package_test_common.sh.
# shellcheck disable=SC2154
state=/var/lib/oxidal-web
computer=$(hostname).local
password() { sed -n 's/^Password: //p' <(oxidal-web password); }
# Ask for a page as a phone would: checked certificate, real name. Prints the status.
ask() {
  local name=$1 port=$2
  shift 2
  curl -sS --max-time 10 -o /tmp/answer -w '%{http_code}' --cacert "$state/public/ca.crt" \
    --resolve "$name:$port:127.0.0.1" "$@" "https://$name:$port${path:-/api/v1/health}" 2> /tmp/curl.log
}
sign_in() { ask "$1" "$2" -u "oxidal:$(password)"; }
expect() { [ "$1" = "$2" ] || fail "$3 Expected $2, got $1. $(cat /tmp/curl.log)"; }
served_until() {
  openssl s_client -connect 127.0.0.1:8443 -servername "$computer" < /dev/null 2> /dev/null |
    openssl x509 -noout -enddate | cut -d= -f2
}
old_site() { curl -fsS --max-time 5 http://127.0.0.1:8081/ | grep -q 'My old site' || fail 'The existing site stopped.'; }
nginx_files() { find /etc/nginx -type f ! -name 'oxidal*.conf' -exec sha256sum {} + | sort; }

step 'install beside an existing website that uses port 8443'
apt-get install -y --no-install-recommends nginx openssl > /tmp/apt.log 2>&1
mkdir /srv/site
echo 'My old site' > /srv/site/index.html
echo 'server { listen 8081; listen 8443; root /srv/site; }' > /etc/nginx/sites-enabled/old-site
systemctl restart nginx
nginx_files > /tmp/nginx-before
install /oxidal.deb || { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
if install /oxidal-web.deb; then fail 'It installed on a port that is in use.'; fi
grep -q 'already uses port 8443' /tmp/apt.log || { tail -30 /tmp/apt.log >&2; fail 'The message is missing.'; }
old_site
systemctl reload nginx || fail 'nginx was left broken.'

step 'use another port'
echo 'port=9443' >> /etc/oxidal/web.conf
dpkg --configure oxidal-web > /tmp/apt.log 2>&1 || { cat /tmp/apt.log >&2; fail 'dpkg stopped.'; }
expect "$(sign_in "$computer" 9443)" 200 'The sign-in failed.'
expect "$(sign_in "$computer" 9443 -H "Origin: https://$computer:9443")" 200 'The own origin failed.'
old_site

step 'purge and install on the usual port'
first=$(password)
apt-get purge -y oxidal-web > /tmp/apt.log 2>&1 || fail 'apt stopped.'
sed -i 's/ listen 8443;//' /etc/nginx/sites-enabled/old-site
systemctl restart nginx
nginx_files > /tmp/nginx-before
install /oxidal-web.deb || { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
[ "$(password)" != "$first" ] || fail 'The password is not new.'
grep -q "https://$computer:8443" /tmp/apt.log || fail 'The address is missing.'

step 'sign in'
expect "$(sign_in "$computer" 8443)" 200 'The sign-in failed.'
grep -q "$commit" /tmp/answer || fail 'Another program answered.'
expect "$(ask "$computer" 8443)" 401 'No password was accepted.'
expect "$(ask "$computer" 8443 -u oxidal:wrong)" 401 'A wrong password was accepted.'
expect "$(ask "$(hostname -I | cut -d' ' -f1)" 8443 -u "oxidal:$(password)")" 200 'The address failed.'
user="oxidal:$(password)"
expect "$(ask "$computer" 8443 -u "$user" -H 'Host: evil.example')" 403 'Another name was accepted.'
expect "$(ask "$computer" 8443 -u "$user" -H 'Origin: https://evil.example')" 403 'Another origin was accepted.'
expect "$(ask "$computer" 8443 -u "$user" -H "Origin: https://$computer:8443")" 200 'The own origin failed.'
expect "$(path=/api/v1/device/certificate ask "$computer" 8443 -u "$user")" 200 'No certificate download.'
cmp /tmp/answer "$state/public/ca.crt" || fail 'The wrong certificate is offered.'
expect "$(path=/api/v1/device/certificate.json ask "$computer" 8443 -u "$user")" 200 'No certificate details.'
grep -q "\"hotspot_download\":null,\"server_names\":\[\"$computer\"" /tmp/answer || fail 'Wrong certificate details.'

step 'keep secrets private'
[ "$(stat -c '%a %U' "$state/private")" = '700 root' ] || fail 'The key folder is open.'
[ "$(stat -c '%a' "$state"/private/* | sort -u)" = 600 ] || fail 'A key file is open.'
[ "$(stat -c '%a %G' "$state/access.htpasswd")" = '640 www-data' ] || fail 'The sign-in file is open.'
if journalctl --no-pager | grep -qF "$(password)" || grep -qF "$(password)" /tmp/apt.log; then
  fail 'The password is in a log.'
fi
openssl verify -x509_strict -CAfile "$state/public/ca.crt" "$state/private/server.pem" > /dev/null || fail 'The certificate is not valid.'
if su -s /bin/sh nobody -c 'oxidal-web password' > /tmp/answer 2>&1; then fail 'Anyone can read the password.'; fi

step 'renew the certificate'
systemctl is-active --quiet oxidal-web.timer || fail 'The timer is not running.'
systemctl start oxidal-web.service
before=$(sha256sum "$state/private/server.pem")
systemctl start oxidal-web.service
[ "$before" = "$(sha256sum "$state/private/server.pem")" ] || fail 'It renewed a new certificate.'
authority=$(sha256sum "$state/public/ca.crt" "$state/private/password")
names=$(openssl x509 -in "$state/private/server.pem" -noout -ext subjectAltName | tail -n +2 | sed 's/IP Address/IP/g')
openssl req -new -newkey rsa:2048 -nodes -keyout /tmp/short.key -out /tmp/short.csr -subj "/CN=$computer" 2> /dev/null
openssl x509 -req -in /tmp/short.csr -out /tmp/short.crt -days 20 -set_serial 7 -CA "$state/private/ca.pem" \
  -CAkey "$state/private/ca.pem" -extfile <(echo "subjectAltName=$names") 2> /dev/null
# Move a new file into place, as a real renewal does. Newer nginx versions keep
# a certificate whose file was overwritten within the same second.
cat /tmp/short.key /tmp/short.crt > "$state/private/short.pem"
chmod 600 "$state/private/short.pem"
mv -f "$state/private/short.pem" "$state/private/server.pem"
systemctl reload nginx
sleep 1
[ "$(date -d "$(served_until)" +%s)" -lt "$(date -d '+21 days' +%s)" ] || fail 'The short certificate is not in use.'
systemctl start oxidal-web.service || fail 'The renewal failed.'
sleep 2
[ "$(date -d "$(served_until)" +%s)" -gt "$(date -d '+360 days' +%s)" ] || fail 'The old certificate is still in use.'
[ "$authority" = "$(sha256sum "$state/public/ca.crt" "$state/private/password")" ] || fail 'The authority or password changed.'
expect "$(sign_in "$computer" 8443)" 200 'The sign-in failed after the renewal.'

step 'follow a new computer name'
hostname stage
systemctl start oxidal-web.service || fail 'The renewal failed.'
sleep 2
expect "$(sign_in stage.local 8443)" 200 'The new name failed.'

step 'make a new password'
first=$(password)
oxidal-web new-password > /dev/null || fail 'It stopped.'
[ "$(password)" != "$first" ] || fail 'The password did not change.'
expect "$(ask stage.local 8443 -u "oxidal:$first")" 401 'The old password still works.'
expect "$(sign_in stage.local 8443)" 200 'The new password failed.'

step 'keep the running site when nginx refuses a change'
echo 'mistake' > /etc/nginx/conf.d/broken.conf
echo 'port=9443' >> /etc/oxidal/web.conf
if oxidal-web apply > /tmp/apt.log 2>&1; then fail 'It reported success.'; fi
expect "$(sign_in stage.local 8443)" 200 'The site stopped.'
rm /etc/nginx/conf.d/broken.conf
sed -i '/^port=/d' /etc/oxidal/web.conf
oxidal-web apply || fail 'It did not recover.'
expect "$(sign_in stage.local 8443)" 200 'The site stopped.'

step 'upgrade and keep the settings'
echo 'names=rehearsal.local' >> /etc/oxidal/web.conf
dpkg-deb -R /oxidal-web.deb /tmp/next
sed -i "s/^Version: .*/&+next1/" /tmp/next/DEBIAN/control
dpkg-deb -b /tmp/next /tmp/next1.deb > /dev/null
authority=$(sha256sum "$state/public/ca.crt" "$state/private/password")
install /tmp/next1.deb || { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
[ "$authority" = "$(sha256sum "$state/public/ca.crt" "$state/private/password")" ] || fail 'The authority or password changed.'
sleep 2
expect "$(sign_in rehearsal.local 8443)" 200 'The extra name failed.'

step 'remove'
apt-get remove -y oxidal-web > /tmp/apt.log 2>&1 || fail 'apt stopped.'
sleep 2
if curl -ks --max-time 3 https://127.0.0.1:8443/ > /dev/null; then fail 'It still answers.'; fi
nginx -t 2> /dev/null || fail 'nginx was left broken.'
old_site
health > /dev/null || fail 'Oxidal itself stopped.'

step 'install again with the same certificate'
install /oxidal-web.deb || { tail -30 /tmp/apt.log >&2; fail 'apt stopped.'; }
[ "$authority" = "$(sha256sum "$state/public/ca.crt" "$state/private/password")" ] || fail 'The authority or password changed.'
expect "$(sign_in stage.local 8443)" 200 'The sign-in failed.'
systemctl is-enabled --quiet oxidal-web.service oxidal-web.timer || fail 'It does not start at boot.'

step 'purge'
apt-get purge -y oxidal-web > /tmp/apt.log 2>&1 || fail 'apt stopped.'
for path in "$state" /etc/oxidal /etc/nginx/conf.d/oxidal.conf; do
  [ ! -e "$path" ] || fail "$path is still there."
done
old_site
nginx_files | diff /tmp/nginx-before - || fail 'Another nginx file changed.'
dpkg --audit | grep -q . && fail 'dpkg reports a broken package.'
exit 0
