// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** A path's pan for people: Centre, or how far left or right (7.26). */
export function panLabel(pan: number): string {
  const amount = Math.round(Math.abs(pan) * 100);
  if (amount === 0) return 'Centre';
  return `${amount}% ${pan < 0 ? 'left' : 'right'}`;
}
