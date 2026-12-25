# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

# Linux build system for releases and local deployment. Debian 12 has the
# oldest system libraries Oxidal supports, so its programs also run on newer
# Debian, Ubuntu and Raspberry Pi OS. See os/README.md.
FROM node:22.21.0-bookworm-slim AS node

FROM rust:1.95-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
  && npm install --global pnpm@10.32.1
RUN apt-get update && apt-get install -y --no-install-recommends \
  libasound2-dev pkg-config liblilv-dev lv2-dev cmake clang python3 \
  libfreetype6-dev libfontconfig1-dev libx11-dev libxrandr-dev \
  libxinerama-dev libxcursor-dev libxcomposite-dev libxi-dev libgl1-mesa-dev \
  && rm -rf /var/lib/apt/lists/*
