// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { EdgeFigure } from './edge-lanes';

/**
 * Metronome settings and accent rules shared by the Sprint 24 samples.
 */
export type Accent = 'strong' | 'normal' | 'soft' | 'silent';
export type Subdivision = 'none' | 'eighths' | 'triplets' | 'sixteenths';
export type ClickSound = 'beep' | 'wood' | 'hihat' | 'rim';
export type ClickSide = 'both' | 'left' | 'right';
export type MetronomeSettings = {
  bpm: number;
  beats: number;
  unit: 4 | 8;
  accents: Accent[];
  subdivision: Subdivision;
  swing: number;
  sound: ClickSound;
  level: number;
  side: ClickSide;
  visualOnly: boolean;
  countIn: 0 | 1 | 2;
};

export const METERS = [
  [2, 4],
  [3, 4],
  [4, 4],
  [5, 4],
  [6, 8],
  [7, 8],
  [12, 8],
] as const;
export const ACCENT_ORDER: Accent[] = ['strong', 'normal', 'soft', 'silent'];
export const ACCENT_NAME: Record<Accent, string> = {
  strong: 'Strong',
  normal: 'Normal',
  soft: 'Soft',
  silent: 'Silent',
};
export const GROUPINGS: Record<number, number[][]> = {
  5: [
    [3, 2],
    [2, 3],
  ],
  7: [
    [2, 2, 3],
    [3, 2, 2],
    [2, 3, 2],
  ],
};

/** Strong on beat 1; compound meters (6/8, 12/8) accent each group of three. */
export function defaultAccents(beats: number, unit: 4 | 8): Accent[] {
  return Array.from({ length: beats }, (_, i) =>
    i === 0 || (unit === 8 && beats % 3 === 0 && i % 3 === 0)
      ? 'strong'
      : 'normal',
  );
}
export function groupAccents(groups: number[]): Accent[] {
  return groups.flatMap((size) =>
    Array.from({ length: size }, (_, i): Accent => (i ? 'normal' : 'strong')),
  );
}
export const grouping = (accents: Accent[]) => {
  const starts = accents.flatMap((a, i) => (a === 'strong' ? [i] : []));
  return starts.map((s, i) => (starts[i + 1] ?? accents.length) - s).join('+');
};

/**
 * The metronome as one reading in the Rig's right margin, beside DSP and CPU:
 * bar and beat, with its light flashing on every beat, oxide on beat 1.
 */
export function beatFigure(beat: {
  bar: number;
  beat: number;
  /** Beats since the click started, so each beat flashes afresh. */
  count: number;
  countingIn?: boolean;
  silent?: boolean;
}): EdgeFigure {
  return {
    label: beat.countingIn ? 'Count-in' : beat.silent ? 'Silent' : 'Bar',
    value: `${beat.bar} · ${beat.beat + 1}`,
    active: true,
    blink: { count: beat.count, strong: beat.beat === 0 },
  };
}
