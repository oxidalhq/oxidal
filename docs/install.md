# Install on Ubuntu, Debian or Raspberry Pi OS

Use this guide to add Oxidal to a computer that already runs Linux. For a
Raspberry Pi that only runs Oxidal, see [Set up a Raspberry Pi 5](setup.md).

> The package is in development. It is tested in containers without a sound
> card, not yet on a real laptop.

## What you need

| Item      | Notes                                                                      |
| --------- | -------------------------------------------------------------------------- |
| System    | Ubuntu 24.04 or 26.04, Debian 12 or 13, or 64-bit Raspberry Pi OS          |
| Processor | 64-bit Intel or AMD (`amd64`), or 64-bit ARM such as a Pi 5 (`arm64`)      |
| Audio     | A USB audio interface                                                      |
| Access    | An account that can use `sudo`, and an internet connection for the install |

## Download

Choose the file for your processor. Run `dpkg --print-architecture` if you are
not sure: it prints `amd64` or `arm64`.

- **A release:** open [Releases](https://github.com/oxidalhq/oxidal/releases)
  and download the `.deb` for your processor, if that release has one.
- **A test build:** sign in to GitHub, open
  [Platform builds](https://github.com/oxidalhq/oxidal/actions/workflows/platform.yml),
  choose a finished run and download `oxidal-deb-amd64` or `oxidal-deb-arm64`
  under **Artifacts**. Unzip it to get the `.deb`. GitHub keeps it for 14 days.

## Install

```sh
sudo apt install ./oxidal_<version>_<arch>.deb
```

The `./` matters: it tells apt to use the file and fetch the libraries it needs.

- **With a desktop:** open **Oxidal** from the applications menu. It does not
  start with the computer.
- **Without a desktop:** Oxidal starts now and at every start-up.

Oxidal opens at `http://localhost:3210` on that computer. Other computers and
phones cannot reach it.

If your desktop is using the audio interface, Oxidal cannot open it. Choose
another output in the desktop's sound settings first.

The first time, Oxidal opens a short [setup guide](first-setup.md).

![Oxidal's welcome screen with a Start setup button](assets/screenshots/setup-welcome.png)

## Upgrade

Install the newer file with the same command. Your library stays. If Oxidal was
running and the new version does not start, the previous one is put back and apt
reports an error.

## Stop or remove

| Command                       | Effect                                                     |
| ----------------------------- | ---------------------------------------------------------- |
| `sudo systemctl stop oxidald` | Stops Oxidal until you open it again                       |
| `sudo apt remove oxidal`      | Removes Oxidal and keeps your library in `/var/lib/oxidal` |
| `sudo apt purge oxidal`       | Also deletes your presets, backing tracks and recordings   |

Effect packs you installed from **Settings → Effects** are ordinary system
packages. Removing Oxidal leaves them in place.

## If it does not work

```sh
systemctl status oxidald
journalctl -u oxidald -n 50
```
