// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { Monitoring } from '../../api';
import { dspTime, rigReadings } from './rigReadings';

const sample = (sequence: number, xruns: number, id = 'one') =>
  ({
    sequence,
    xruns,
    preset: { kind: 'rig', id },
    audio: {
      frames: sequence * 96,
      input: [{ peak_dbfs: -22 }],
      output: [{ peak_dbfs: -95 }],
      process_us_p95: 2820,
      deadline_us: 2000,
    },
  }) as unknown as Monitoring;
it('separates scene changes, preset changes and worker counter resets', () => {
  const a = rigReadings(null, sample(1, 80), true);
  const b = rigReadings(a, { ...sample(2, 83), scene_id: 'lead' }, true);
  expect(b.baseline).toBe(80);
  expect(rigReadings(b, sample(3, 83, 'two'), true).baseline).toBe(83);
  expect(rigReadings(b, sample(3, 2), true).baseline).toBe(0);
  expect(dspTime(sample(3, 2).audio)).toEqual({
    text: '2.82 / 2.00 ms',
    over: true,
  });
});
it('counts fresh silent readings only once and clears stale input', () => {
  const a = rigReadings(null, sample(1, 0), true);
  const b = rigReadings(a, sample(1, 0), true);
  expect(b.silent).toBe(1);
  const c = rigReadings(b, sample(2, 0), true);
  expect(rigReadings(c, sample(3, 0), true).silent).toBe(3);
  expect(rigReadings(c, sample(3, 0), false).silent).toBe(0);
});
