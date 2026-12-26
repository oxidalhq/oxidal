// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** A path's pan for people: Centre, or how far left or right (7.26). */
export function panLabel(pan: number): string {
  const amount = Math.round(Math.abs(pan) * 100);
  if (amount === 0) return 'Centre';
  return `${amount}% ${pan < 0 ? 'left' : 'right'}`;
}

/** A path's level for people, from its gain: "0.0 dB", or Off when silent. */
export function levelLabel(gain: number): string {
  if (gain <= 0.001) return 'Off';
  const db = Math.round(200 * Math.log10(gain)) / 10;
  return `${(db || 0).toFixed(1)} dB`;
}
