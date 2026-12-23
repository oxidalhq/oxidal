<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Open Oxidal from a phone or another computer

The `oxidal` package answers on its own computer only. Add `oxidal-web` to open
it from phones and other computers on your network, over HTTPS with a sign-in.

> The package is in development. It is tested in containers, not yet with a
> real phone and laptop.

## Install

First [install Oxidal](install.md). The same download also holds `oxidal-web`.
Paste this:

```sh
cd "$(mktemp -d)"
unzip ~/Downloads/oxidal-deb-$(dpkg --print-architecture).zip
sudo apt install -y ./oxidal-web_*_all.deb
sudo oxidal-web password
```

The install prints the addresses to open, such as `https://studio.local:8443`
for a computer named `studio`. The second command shows the name and password.
Both were made on this computer. There is no shared or default password.

- Your browser warns about the certificate until you install the computer's own
  certificate authority on your phone. Sign in, then download it from
  `https://studio.local:8443/api/v1/device/certificate`.
- Names ending in `.local` need `avahi-daemon`, which most desktops already
  have. The computer's network address also works.
- If a firewall is on, allow the port. With `ufw`: `sudo ufw allow 8443/tcp`.

Oxidal adds one nginx site and leaves your other sites as they are. If nginx
was not installed before, it also starts its own welcome page on port 80.

## Commands

| Command                        | Effect                                                 |
| ------------------------------ | ------------------------------------------------------ |
| `sudo oxidal-web password`     | Shows the sign-in name and password                    |
| `sudo oxidal-web new-password` | Makes a new password. The old one stops working        |
| `sudo oxidal-web addresses`    | Lists the addresses that work                          |
| `sudo oxidal-web apply`        | Uses changed settings and renews what needs renewing   |
| `sudo apt remove oxidal-web`   | Stops access. Keeps the certificate and password       |
| `sudo apt purge oxidal-web`    | Also deletes the certificate, its key and the password |

## Change the port or add a name

Edit `/etc/oxidal/web.conf`, then run `sudo oxidal-web apply`.

```ini
port=9443
names=rehearsal.local 10.0.0.5
```

The computer's own name, that name with `.local`, and its current IPv4 addresses
are always included. If another program uses the port, nothing changes and the
command says so. When that happens during the install, choose a port and run
`sudo dpkg --configure oxidal-web`.

## Certificate

- The certificate lasts one year. A timer checks every hour and at start-up. It
  renews with 60 days left, or when the computer's name or address changes.
- Renewal uses the same authority, so phones that trust it need no change. The
  authority lasts ten years.
- The authority's private key stays in `/var/lib/oxidal-web/private/`, which only
  root can read. Anyone who gets that key can imitate websites to the phones that
  trust it. If the computer is stolen, remove the authority from those phones.
- To start again with a new authority and password, purge the package and
  install it again.

## If it does not work

```sh
systemctl status nginx oxidal-web
journalctl -u oxidal-web -n 50
```
