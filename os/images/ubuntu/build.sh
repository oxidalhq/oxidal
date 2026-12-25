#!/bin/sh
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Builds Oxidal OS from Ubuntu's packages on your own computer. It needs only
# Docker. The result is a file: nothing here writes to a drive.
#
# Usage: sh os/images/ubuntu/build.sh <oxidal-deb-amd64.zip>
set -eu
[ $# = 1 ] && [ -f "$1" ] || {
  echo 'Usage: sh os/images/ubuntu/build.sh <oxidal-deb-amd64.zip>' >&2
  exit 2
}
download=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
cd "$(dirname "$0")/../../.."
folder=$(pwd)

docker build -t oxidal-image-builder - << 'END'
FROM docker:29-cli AS docker
FROM rust:1.95.0-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends unzip && rm -rf /var/lib/apt/lists/*
COPY --from=docker /usr/local/bin/docker /usr/local/bin/docker
END

# The builder starts the other containers itself, so it uses this computer's
# Docker, and the folder has the same name inside and outside.
docker run --rm \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "$folder:$folder" -w "$folder" \
  -v "$download:/oxidal-deb.zip:ro" \
  -v oxidal-image-builder:/usr/local/cargo/registry \
  -e CARGO_TARGET_DIR=/tmp/target -e RUSTUP_TOOLCHAIN=1.95.0 \
  -e OWNER="$(id -u):$(id -g)" \
  oxidal-image-builder sh -euc '
    cargo build --locked --quiet -p oxidal-release
    mkdir -p .local/artifacts .local/images
    unzip -qo /oxidal-deb.zip "*.deb" -d .local/artifacts
    /tmp/target/debug/oxidal-release image ubuntu
    /tmp/target/debug/oxidal-release image compress ubuntu
    chown "$OWNER" .local .local/artifacts .local/artifacts/*.deb .local/images .local/images/oxidal-os-*
  '
echo 'Your image is ready:'
ls -1t .local/images/oxidal-os-*-ubuntu-amd64.img.xz | head -n 1
