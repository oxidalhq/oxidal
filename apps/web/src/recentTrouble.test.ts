// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { healthOf } from '@oxidal/design-system/lib/health';

import { recentTrouble } from './recentTrouble';

const second = 48_000;
const at = (seconds: number, change = {}) => ({
  frames: seconds * second,
  sampleRate: second,
  peak: 0.2,
  late: 0,
  xruns: 0,
  clips: 0,
  ...change,
});
const word = (trouble: ReturnType<typeof recentTrouble>) =>
  healthOf({
    dsp: { p95: 0.15, peak: 2.7 },
    xruns: 1,
    clips: 3,
    recent: trouble!.recent,
  }).word;

it('leaves trouble from before this screen opened out of the light', () => {
  const past = { late: 4, xruns: 1, clips: 3 };
  const opened = recentTrouble(null, at(9000, past));
  expect(word(opened)).toBe('All good');
  expect(word(recentTrouble(opened, at(9001, past)))).toBe('All good');
});

it('shows new trouble for a minute, then clears it', () => {
  for (const [change, expected] of [
    [{ late: 1 }, 'Near its limit'],
    [{ peak: 0.95 }, 'Near its limit'],
    [{ xruns: 1 }, 'Dropouts'],
    [{ clips: 2 }, 'Clipping'],
  ] as const) {
    const after = { ...change, peak: 0.2 };
    let trouble = recentTrouble(recentTrouble(null, at(10)), at(11, change));
    expect(word(trouble)).toBe(expected);
    trouble = recentTrouble(trouble, at(70, after));
    expect(word(trouble)).toBe(expected);
    trouble = recentTrouble(trouble, at(72, after));
    expect(word(trouble)).toBe('All good');
  }
});

it('counts what happens after audio starts again as new', () => {
  const before = recentTrouble(null, at(500, { xruns: 6 }));
  expect(word(recentTrouble(before, at(1, { xruns: 1 })))).toBe('Dropouts');
  expect(word(recentTrouble(before, at(1)))).toBe('All good');
});

it('keeps the last reading while no meters arrive', () => {
  const trouble = recentTrouble(
    recentTrouble(null, at(1)),
    at(2, { xruns: 1 }),
  );
  expect(recentTrouble(trouble, null)).toBe(trouble);
});
