// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** The current setting of a pedal on the rig canvas. @see docs/interface.md */
export type BlockReading = {
  symbol: string;
  label: string;
  value: string;
  varies: boolean;
  sceneColour?: string;
  /** Where its knob stands, from 0 to 1. */
  at?: number;
};

export function describeReading(reading: BlockReading) {
  return (
    reading.label +
    ' ' +
    reading.value +
    (reading.varies ? ' (varies by scene)' : '')
  );
}

export function readingSummary(readings: readonly BlockReading[]) {
  return readings.map(describeReading).join(' · ');
}
