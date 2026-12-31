# Build and maintain Oxidal images

This page is for people who build the Raspberry Pi image or work on the
operating-system side of Oxidal. To use a built image, see
[Set up a Raspberry Pi 5](../docs/setup.md).

## Target installation routes

The same Rust daemon, audio workers, preset formats and browser interface serve
every target. Only the Raspberry Pi 5 route exists today.

| Target                                | Delivery                                             | Status                                                                         |
| ------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| Raspberry Pi 5                        | ARM64 bundle assembled into a Raspberry Pi OS image  | Built and tested with a Hotone Jogg interface.                                 |
| x86-64 laptops, desktops and mini PCs | Install into an existing Debian or Ubuntu system     | In development. The `.deb` is tested in containers only, not on a real laptop. |
| Raspberry Pi 4                        | The Pi 5 route                                       | Planned. It needs its own performance measurements.                            |
| Orange Pi and other ARM64 boards      | The ARM64 bundle, with an image for the chosen board | Candidate. No board is selected.                                               |

Rules for every target:

- An install on an ordinary Linux computer must not change its network, desktop
  or boot settings, and must not apply the Pi hotspot or partition layout.
- Playback and control must not depend on a controller board or GPIO.
- Each target's audio devices, latency and capacity are measured on that
  target. A result on one machine is not a result on another.
- The first laptop target is 64-bit x86. 32-bit computers are out of scope.

## Build the Raspberry Pi image

The base is Raspberry Pi OS Lite ARM64 (Debian 13 "Trixie", 2026-10-06). Its
URL and SHA-256 are pinned in `os/manifests/base.json`.

**You need** an ARM64 Linux build machine or container with:

- the build tools in the [native adapter guide](../docs/native-tone3000.md);
- `libguestfs-tools`, QEMU, `xz-utils`, `openssl`, `liblilv-dev`, `lv2-dev`,
  `libasound2-dev` and `pkg-config`.

```sh
pnpm check
pnpm native:check
pnpm lv2:check
pnpm build:linux arm64
python3 os/scripts/provision.py --create-access .local/device-access
# Download the exact URL in os/manifests/base.json to .local/images/base.img.xz.
python3 os/scripts/provision.py --verify-image .local/images/base.img.xz
python3 os/scripts/image.py \
  --base .local/images/base.img.xz \
  --bundle .local/artifacts/oxidal-linux-arm64-appliance \
  --access .local/device-access \
  --output .local/images/oxidal-prototype.img
```

```mermaid
flowchart LR
    Src[Source at a clean commit] --> Bundle["pnpm build:linux arm64"]
    Bundle --> Image[image.py]
    Base[Pinned Raspberry Pi OS image] --> Image
    Access[Passwords and certificate] --> Image
    Image --> Test[Installed-system tests]
    Test --> Out[Image, checksum and manifest]
```

- The builder writes regular files only. It has no command that writes to a
  card or disk.
- `--create-access` writes your passwords and certificate to
  `.local/device-access/`. Keep that folder private. Reusing it keeps the same
  passwords; a new folder makes new ones.
- If installation or a test fails, the builder produces no success report. Do
  not use that image. Fix the fault and build to a new file name.
- Source versions are pinned by hash. Debian package versions are recorded but
  not pinned, so a rebuild can be audited but is not bit-for-bit identical.

| Option                  | Effect                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `--profile appliance`   | The default. Turns off automatic apt updates and other background maintenance.                |
| `--profile development` | Adds ALSA, LV2 and process diagnostics, and the [local deployment](#local-deployment) helper. |
| `--boot-splash`         | Shows the Oxidal artwork during start-up, using Plymouth.                                     |

## What the image contains

| Area       | Details                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Size       | 12 GiB. Use a card of 16 GB or more.                                                                                           |
| Partitions | The vendor boot partition, an 8 GiB system partition, and a data partition that grows to fill the card.                        |
| Data       | The library and `~/Bulk` share the growing data partition at `/var/lib`. Temporary files in `/tmp` can use up to 2 GiB of RAM. |
| Start-up   | No desktop. Audio, network and the web server start without a login.                                                           |
| Audio      | The performance CPU governor and bounded real-time scheduling. The daemon runs without privileges.                             |
| Network    | HTTPS with sign-in, mDNS, SSH, Ethernet and a password-protected 2.4 GHz hotspot on `wlan0`.                                   |
| Effects    | Oxidal's own effects and LittleFly. Debian effect packs are installed later from **Settings → Effects**.                       |
| Sounds     | The library starts empty; add sounds from **Library → Oxidal sounds**. No captures or impulse responses.                       |
| Terminal   | The [browser terminal and diagnostics](../docs/debug-console.md) services.                                                     |

The hotspot starts with the New Zealand radio rules. Setup asks for the country
first, and **Settings → Network** can change it later.

The storage lock is available only on this image layout. See
[storage lock](../docs/storage-lock.md).

## Build the small images

A smaller system for the Pi and for 64-bit PCs is in preparation. It is built
from a list of packages with one command. See [Oxidal OS images](images/README.md).

## Build the Debian packages

`pnpm build:packages` packs each bundle in `.local/artifacts/` as three
packages. It compiles nothing, so the packages and the bundle hold the same
programs.

| Package            | Processor        | Contents                                                   |
| ------------------ | ---------------- | ---------------------------------------------------------- |
| `oxidal`           | `arm64`, `amd64` | The daemon, workers, interface and effects                 |
| `oxidal-web`       | `all`            | [HTTPS access with sign-in](../docs/web-access.md)         |
| `oxidal-appliance` | `arm64`, `amd64` | The parts only Oxidal OS uses. It refuses any other system |

Only an unchanged, tagged commit gets a plain version. Any other build is named
like `1.0.0+dev202612230130.0123abcd`, with its commit time, so a later test
build installs as an upgrade.

- Oxidal's files go in `/opt/oxidal`. The library stays in `/var/lib/oxidal`.
- `os/config/oxidald.service` is shared with the image.
  `os/config/oxidald-appliance.conf` holds the settings only the image uses.
- The package never changes network, desktop, boot, disk or CPU settings.
- An upgrade that does not start puts the previous version back and reports a
  failed upgrade. Installing a newer package tries again. The check runs only
  if Oxidal was running before the upgrade.
- `os/debian/` holds the scripts that run during install, upgrade and removal,
  with `web/` and `appliance/` for the other two packages.

See [Install on Ubuntu, Debian or Raspberry Pi OS](../docs/install.md) for use.

### What `oxidal-appliance` expects from an image

- `/usr/lib/oxidal-os/release` exists before the package is unpacked.
- The image is built without a running systemd. Every password and key is then
  made at the first start, and none is in the image.
- The image builder provides partitions, `/usr/share/oxidal/storage-layout-v1`,
  the boot command line and an empty `/etc/machine-id`.

At the first start `oxidal-first-start.service` makes the hotspot name and
password, the `oxidal-admin` password and the SSH host keys. `oxidal-web` makes
the certificate authority, certificate and sign-in password. Anything that
already exists is kept, so an earlier step may set it.

The device writes the list to `oxidal-passwords.txt` on the boot partition once
and shows it on an attached screen. After you delete the file, the next start no
longer shows it.

## Tests

| Command or file                 | What it checks                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `sh os/scripts/check.sh`        | The OS scripts. On Linux with nginx and openssl it also tests TLS, sign-in and origin checks.                |
| `os/tests/test_installed.py`    | Run by the image build: libraries, daemon start, editor, audio discovery and clean shutdown.                 |
| `os/tests/test_boot.py`         | Starts the image under QEMU: services, HTTPS sign-in, recovery login and the debug service.                  |
| `pnpm test:packages`            | Installs, upgrades, removes and purges the packages in containers. Add a system or package name to run less. |
| `os/tests/test_storage_boot.py` | Switches the storage lock across four restarts on a disposable copy.                                         |

```sh
OXIDAL_TEST_BOOT_IMAGE=/absolute/path/to/oxidal-prototype.img \
OXIDAL_TEST_BOOT_KERNEL=/boot/vmlinuz-MATCHING-ARM64-VERSION \
OXIDAL_TEST_BOOT_INITRD=/boot/initrd.img-MATCHING-ARM64-VERSION \
OXIDAL_TEST_BOOT_CA=/absolute/path/to/device-access/ca.crt \
python3 -m unittest discover -s os/tests -p test_boot.py -v
```

The build machine must provide `/lib/modules/MATCHING-ARM64-VERSION`. The tests
never change the image they are given. They are software checks. They do not
measure audio, Wi-Fi or SD-card behaviour on a real Pi.

## Development images

A development image is for testing your own changes on your own device. Do not
distribute one.

| Option to `image.py`                      | Adds                                                      |
| ----------------------------------------- | --------------------------------------------------------- |
| `--development-presets PATH`              | TONE3000 presets from a local folder, imported unchanged. |
| `--development-library-backup BACKUP.tar` | A whole library exported from **Settings → Maintenance**. |

- Use one option or the other.
- Presets and captures may belong to other people. Including them in an image
  gives you no right to pass them on.
- A library backup can hold recordings, stems and chord sheets. Leave recordings
  out to keep the image small, and [load them](../docs/library.md#load-a-backup)
  on the device afterwards.
- The backup is checked and cleaned first: account sign-ins, assistant keys,
  caches and the play-at-power-on choice are removed. Reconnect TONE3000 and
  your assistants afterwards.
- For an image that is already built, `os/scripts/development_library.py
--backup BACKUP --output NEW_OVERLAY.tar` produces the same files as an
  overlay.

## Local deployment

`pnpm deploy:local` builds on a Mac or Linux computer with Docker and installs
over SSH on a development image.

```sh
pnpm deploy:local                 # splitter, binaries and interface
pnpm deploy:local ui              # one part only
pnpm deploy:local lv2             # Oxidal's effect bundles
pnpm deploy:local bins --build-only
```

| Part             | Installs                                                          |
| ---------------- | ----------------------------------------------------------------- |
| `splitter`       | The stem-splitter runtime and its checked model files             |
| `bins`           | The daemon, every audio worker and the TONE3000 library, together |
| `ui`             | The browser interface                                             |
| `lv2`            | Oxidal's own effect bundles. Not in the default set.              |
| `helper`         | The deployment helper itself. Needed once on older images.        |
| `device-service` | The root network service                                          |
| `certificate`    | The public certificate downloads                                  |

- `helper` and `device-service` ask for the administrator password. The
  default parts do not.
- `OXIDAL_PI` sets the SSH target. The default is `oxidal-admin@oxidal.local`.
- `OXIDAL_SPLITTER_MODELS` names the folder with the four model files listed in
  `thirdparty/demucs-onnx/SHA256SUMS.models`.
- `--build-only` builds and checks without connecting to the device.
- Each archive is sent with its SHA-256. The helper on the device checks it,
  refuses links and paths outside its target, and enforces size limits.
- The daemon and its workers are always installed together.
- If the daemon fails to start after an update, the helper restores the
  previous files. One previous set is kept.
- The `appliance` profile has neither the helper nor its sudo rule.

To update the root network service:

```sh
pnpm deploy:local device-service --build-only
pnpm deploy:local device-service
```

To add certificate downloads to an older development image:

```sh
pnpm deploy:local helper
OXIDAL_ACCESS_DIR=/path/to/original-device-access pnpm deploy:local certificate
```

See [network, effect packs and power](../docs/device-service.md#updating-the-root-service).

## Staging into a test root

`provision.py --target-root PATH` plans an install into a disposable Debian 13
root without writing. Add `--apply` to write.

| Option          | Effect                               |
| --------------- | ------------------------------------ |
| `--bundle PATH` | Adds the verified application files. |
| `--access PATH` | Adds the HTTPS configuration.        |
| `--hotspot`     | Adds the hotspot. Raspberry Pi only. |

It checks every path and hash before it writes, and it refuses symbolic links
and the build machine's own root. Without a bundle the result cannot run.

## Planned

- **Any ALSA audio device.** Choose input and output channels, use separate
  input and output devices, and reconnect predictably. Today both directions
  must use the same device. See [audio setup](../docs/audio.md).
- **Desktop authoring.** An optional desktop session that hands the audio
  interface to the TONE3000 standalone application and back, with presets
  moved by `.t3kpreset` import and export.
- **Laptop packages** for Debian and Ubuntu, with install, upgrade and removal.
- **Updates with rollback** for the Pi image.
