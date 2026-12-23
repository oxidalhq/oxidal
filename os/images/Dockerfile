# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Tools that make and start Oxidal OS images. See os/images/README.md.
FROM debian:13 AS build
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    apt-utils ca-certificates debian-archive-keyring dosfstools e2fsprogs fdisk mmdebstrap \
    mtools systemd-repart ubuntu-keyring uidmap xz-utils zstd \
  && rm -rf /var/lib/apt/lists/*
ADD --checksum=sha256:2e727149d7acb8cc7f604e66d0049161039c8aa1eaf1175e54f9e69d963d60e4 \
  https://archive.raspberrypi.com/debian/pool/main/r/raspberrypi-archive-keyring/raspberrypi-archive-keyring_2025.1+rpt1_all.deb /tmp/raspberrypi.deb
RUN dpkg -i /tmp/raspberrypi.deb && rm /tmp/raspberrypi.deb

# The Pi 5 kernel cannot use QEMU's drives, so the start test borrows Debian's.
FROM build AS start
RUN if [ "$(dpkg --print-architecture)" = arm64 ]; then kernel=linux-image-arm64; fi \
  && apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    initramfs-tools $kernel ovmf qemu-system-arm qemu-system-x86 qemu-utils \
  && rm -rf /var/lib/apt/lists/*
