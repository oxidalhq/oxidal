// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** Period sizes offered: powers of two plus USB packet-aligned choices, since full-speed
 * interfaces transfer in 1 ms packets (48 frames at 48 kHz). */
export const BUFFER_SIZES = [
  16, 32, 48, 64, 96, 128, 192, 256, 512, 1024, 2048,
];
