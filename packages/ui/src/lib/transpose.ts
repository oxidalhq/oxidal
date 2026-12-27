// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

export function interval(value: number) {
  return value === 0 ? '0' : (value < 0 ? '−' : '+') + Math.abs(value);
}
