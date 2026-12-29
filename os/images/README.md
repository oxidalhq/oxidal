<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Oxidal OS images

Oxidal OS is a small system that only runs Oxidal. It is built from nothing
with a list of packages, not cut down from a full system.

| Name     | For                                               | Built from                         | Published           |
| -------- | ------------------------------------------------- | ---------------------------------- | ------------------- |
| `pi5`    | An SD card, for use with Raspberry Pi 5           | Debian 13 and Raspberry Pi updates | Yes                 |
| `pc`     | A USB drive for 64-bit PCs that start with UEFI   | Debian 13                          | Yes                 |
| `ubuntu` | The same, built by you from Ubuntu 26.04 packages | Ubuntu 26.04                       | The build tool only |

The [install guide](../../docs/oxidal-os.md) has the steps for a card or USB drive.
These images have not been started on a real computer yet. The full-size image
in the [parent guide](../README.md) remains the tested one.

## Build one

**You need** Docker, Rust with `rust-script`, about 15 GB of free disk space and
Oxidal's three packages for the right processor in `.local/artifacts/`:

```sh
pnpm build:linux arm64      # x64 for a PC
pnpm build:packages
rust-script scripts/release.rs image pi5
rust-script scripts/release.rs image start pi5
rust-script scripts/release.rs image compress pi5
```

- The result is a file in `.local/images/`. No command here writes to a card,
  a drive or the computer's own system.
- File names end in `rpi5-arm64`, `pc-amd64` or `ubuntu-amd64`, for example
  `oxidal-os-VERSION-rpi5-arm64.img` and
  `oxidal-os-VERSION-rpi5-arm64.packages.tsv`.
- Beside the image are its checksum and a list of every package with its exact
  version and the name and version of its source package.
- `image sources pi5` lists where the source of each package is, in
  `.sources.tsv`. It also downloads the packages that Raspberry Pi changed,
  unless an earlier release already has them.
- `--without-oxidal` builds the system alone, to measure it. Do not use that
  image.

## The Ubuntu version

[One script](../../docs/oxidal-os.md#build-your-own-from-ubuntu) builds from
Ubuntu's own packages on your computer, with only Docker. Keep the result for yourself. Canonical's
[policy](https://canonical.com/legal/intellectual-property-policy) limits
sharing a changed Ubuntu, so this project does not publish that image.

## What is allowed in

| File                | Holds                                                        |
| ------------------- | ------------------------------------------------------------ |
| `packages.txt`      | Every package, the systems that use it and the reason        |
| `services.txt`      | Everything that starts, is blocked or runs, with the reason  |
| `<name>/partitions` | The start-up, system and data partitions                     |
| `<name>/files`      | Settings that are not part of a package. `common` is for all |

The build stops, and keeps no image, when it finds:

- a package or service that is not listed, or a listed service that is off;
- a system larger than its limit: 450 MB for the Pi and 750 MB for a PC,
  without Oxidal itself;
- a password, private key, device identity or sign-in file;
- Python; or
- a package without its licence file. Manual pages, translations and other
  documentation are left out.

## On the device

- Pi 5 cards need at least 16 GB. The system gets 8 GiB. The administrator's
  `~/Bulk` directory shares the growing data partition with the library.
  The RAM-backed `/tmp` has a 2 GiB limit and clears at restart.
- The first start makes the device's own identity, passwords, keys and
  certificate, and grows the data partition to fill the card or drive.
- The passwords are in `oxidal-passwords.txt` on the start-up partition, and on
  a connected screen. Delete the file after you copy them.
- The library, network settings and package lists are on the data partition.
- The PC image starts from its USB drive only. It adds no start-up entry to the
  computer and mounts none of its drives.
- The storage lock works on the Pi. A PC does not offer it yet.

## What the start test proves

`image start` copies nothing into the image. It starts it in QEMU with a
separate test disk, on a 16 GB drive, and checks that:

- every service starts and none is unlisted;
- the daemon answers, and HTTPS needs the sign-in;
- the data partition fills the drive;
- the second start keeps the saved data, keys and certificate; and
- on the Pi image, a third start with the storage lock does too, with a
  read-only system partition.

| Image | Used from the image itself                          | Not tested                                                                                                         |
| ----- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pi5` | Everything except the kernel, which is only started | The Pi firmware reading the card, `config.txt`, SD card, Wi-Fi, hotspot, USB audio, screen, temperature and timing |
| `pc`  | Everything from UEFI with Secure Boot onwards       | Wi-Fi, USB audio, screen, and how a real computer's UEFI treats the drive                                          |
