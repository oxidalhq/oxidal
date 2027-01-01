// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, test } from 'vitest';

import { type HeavyWatch, liteChoice, watchHeavyRig } from './heavyRig';

const RATE = 48_000;
/** One reading per `every` seconds; each row is [late so far, p95]. */
function play(rows: [number, number][], every = 1, revision = 'a') {
  const seen: boolean[] = [];
  let watch: HeavyWatch | null = null;
  rows.forEach(([late, p95], index) => {
    watch = watchHeavyRig(watch, {
      revision,
      frames: (index + 1) * every * RATE,
      sampleRate: RATE,
      late,
      p95,
    });
    seen.push(!!watch?.heavy);
  });
  return { seen, watch: watch as HeavyWatch | null };
}

test('late audio that goes on for four seconds means too heavy', () => {
  const { seen } = play([
    [300, 1.1],
    [700, 1.1],
    [1100, 1.1],
    [1500, 1.1],
    [1900, 1.1],
    [2300, 1.1],
  ]);
  expect(seen).toEqual([false, false, false, false, false, true]);
  // E-paper reads every five seconds.
  expect(
    play(
      [
        [300, 1.1],
        [700, 1.1],
        [1100, 1.1],
      ],
      5,
    ).seen,
  ).toEqual([false, false, true]);
});

test('old counts, one slow moment and a busy device do not', () => {
  const steady = (late: number, p95: number) =>
    play(Array.from({ length: 12 }, () => [late, p95] as [number, number]));
  expect(steady(5000, 1.1).seen.some(Boolean)).toBe(false);
  expect(
    play([
      [0, 0.5],
      [9, 1.1],
      ...Array.from({ length: 9 }, () => [9, 0.5] as [number, number]),
    ]).seen.some(Boolean),
  ).toBe(false);
  // Late blocks now and then, while the rig itself has room to spare.
  expect(
    play(
      Array.from({ length: 12 }, (_, n) => [n, 0.6] as [number, number]),
    ).seen.some(Boolean),
  ).toBe(false);
});

test('it clears after ten quiet seconds, on another preset and on a restart', () => {
  const rows = Array.from(
    { length: 7 },
    (_, n) => [n * 300, 1.1] as [number, number],
  );
  const { watch } = play(rows);
  expect(watch?.heavy).toBe(true);
  const at = (revision: string, seconds: number, late = 1800) =>
    watchHeavyRig(watch, {
      revision,
      frames: seconds * RATE,
      sampleRate: RATE,
      late,
      p95: 0.4,
    })?.heavy;
  expect(at('a', 12)).toBe(true);
  expect(at('a', 17)).toBe(false);
  expect(at('b', 8)).toBe(false);
  expect(at('a', 1, 0)).toBe(false);
  expect(watchHeavyRig(watch, null)).toBeNull();
});

test('Lite changes every capture and keeps the other choices', () => {
  const rig = (size: number) => [
    { id: 'amp', name: 'Amp', blocks: [{ id: 'one', name: 'One', size }] },
  ];
  expect(liteChoice(undefined, rig(1))).toMatchObject({
    enabled: true,
    nam_size: 0,
  });
  expect(liteChoice(undefined, rig(0))).toBeNull();
  expect(liteChoice(undefined, [])).toBeNull();
  const choice = liteChoice(
    {
      enabled: true,
      oversampling: 4,
      target_frames: 128,
      instances: {
        amp: { oversampling: 2, blocks: { one: 1 } },
        cab: { blocks: { two: 1 } },
      },
    },
    rig(1),
  );
  expect(choice).toEqual({
    enabled: true,
    nam_size: 0,
    oversampling: 4,
    target_frames: 128,
    instances: { amp: { oversampling: 2 } },
  });
  // Choices that were switched off do not come back with it.
  expect(
    liteChoice({ enabled: false, oversampling: 2, target_frames: 64 }, rig(1)),
  ).toMatchObject({ nam_size: 0, target_frames: 64 });
});
