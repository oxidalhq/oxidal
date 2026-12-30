// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { BankProgress } from '../lib/bank-progress';

const NAMES = [
  'Beefy Blues Stack Dual',
  'Blue Hammer',
  'Bogner Fullstack + Octave',
  'Caught Moments',
  'Dumble Spread + Hold',
  'Matchless Crunch into a very wide stereo hall',
  'All-Night Atlas',
  'Friday rehearsal',
];

/** Invented banks for the stories: `total` presets, `ready` of them loaded. */
export function sampleBank(
  state: BankProgress['state'],
  ready: number,
  total = 33,
  change: Partial<BankProgress> = {},
): BankProgress {
  const next = state === 'preparing' || state === 'failed' ? state : 'waiting';
  return {
    state,
    ready,
    total,
    elapsedMs: 4800,
    presets: Array.from({ length: total }, (_, i) => ({
      id: `rig-${i + 1}`,
      name:
        i < NAMES.length
          ? NAMES[i]!
          : `${NAMES[i % NAMES.length]!} ${Math.floor(i / NAMES.length) + 1}`,
      state: i < ready ? 'ready' : i === ready ? next : 'waiting',
    })),
    ...change,
  };
}

/** One in the middle of loading, one that stopped at its second preset. */
export const PREPARING_BANK = sampleBank('preparing', 8, 33, {
  elapsedMs: 1300,
});
export const STARTING_BANK = sampleBank('preparing', 33, 33, {
  elapsedMs: 4700,
});
export const FAILED_BANK = sampleBank('failed', 1, 32, {
  elapsedMs: 900,
  playing: 'rig-1',
  failure:
    'Could not load Blue Hammer. The capture “Plexi bright 6” is missing.',
});
export const READY_BANK = sampleBank('ready', 32, 32, { playing: 'rig-5' });
