// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Two decimals, or two significant figures for very small settings.
export function readable(n: number) {
  return Number(Math.abs(n) < 0.1 ? n.toPrecision(2) : n.toFixed(2));
}
