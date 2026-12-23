# Install on Ubuntu, Debian or Raspberry Pi OS

For a computer that already runs Linux. For a Raspberry Pi that only runs
Oxidal, see [Set up a Raspberry Pi 5](setup.md).

> In development. Tested in containers without a sound card, not yet on a real
> laptop.

**You need:** Ubuntu 24.04 or 26.04, Debian 12 or 13, or 64-bit Raspberry Pi
OS; a USB audio interface; and an account that can use `sudo`.

## 1. Download

1. Sign in to GitHub and open
   [Platform builds](https://github.com/oxidalhq/oxidal/actions/workflows/platform.yml).
2. Open the newest run with a green tick.
3. Under **Artifacts**, click the file for your computer:

| Computer                     | File               |
| ---------------------------- | ------------------ |
| Intel or AMD laptop, desktop | `oxidal-deb-amd64` |
| Raspberry Pi                 | `oxidal-deb-arm64` |

GitHub keeps each file for 14 days. When a
[release](https://github.com/oxidalhq/oxidal/releases) includes a `.deb`, you can
use that instead.

## 2. Install

Open a terminal, paste this and press Enter:

```sh
sudo apt update
sudo apt install -y unzip
cd "$(mktemp -d)"
unzip ~/Downloads/oxidal-deb-$(dpkg --print-architecture).zip
sudo apt install -y ./oxidal_*.deb
```

If you downloaded a `.deb` from a release, paste this instead:

```sh
sudo apt update
sudo apt install -y ~/Downloads/oxidal_*_$(dpkg --print-architecture).deb
```

A note that the download is "performed unsandboxed" is harmless.

## 3. Open

1. In the desktop's sound settings, choose an output that is **not** your
   guitar interface. Oxidal needs the interface to itself.
2. Open **Oxidal** from the applications menu.
3. Follow the [setup guide](first-setup.md).

![Oxidal's welcome screen with a Start setup button](assets/screenshots/setup-welcome.png)

Without a desktop, Oxidal starts by itself. Open `http://localhost:3210` on that
computer. To use a phone, see
[Open Oxidal from a phone or another computer](web-access.md).

## Upgrade

Delete the old download, then repeat steps 1 and 2. Your library stays. If
Oxidal was running and the new version does not start, the previous one is put
back.

## Stop

```sh
sudo systemctl stop oxidald
```

## Remove

Keep your presets and recordings:

```sh
sudo apt remove -y oxidal
```

Delete everything, including presets, backing tracks and recordings:

```sh
sudo apt purge -y oxidal
```

Effect packs you installed from **Settings → Effects** stay in place.

## If it does not work

Paste this, then copy what it prints into your report:

```sh
systemctl status oxidald --no-pager
journalctl -u oxidald -n 50 --no-pager
```
