// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** A made-up waveform for practice stories: two louder sections. */
export function exampleWaveform(n = 120): number[] {
  return Array.from({ length: n }, (_, i) => {
    const section = Math.sin((i / n) * Math.PI * 4) * 0.25 + 0.6;
    return Math.max(
      0.12,
      Math.min(
        1,
        section + Math.sin(i * 1.7) * 0.18 + Math.sin(i * 0.31) * 0.1,
      ),
    );
  });
}
