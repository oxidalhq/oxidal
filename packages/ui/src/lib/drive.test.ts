// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, test } from 'vitest';

import { type Drive, driveNote, matched } from './drive';

const amp: Drive = {
  on: true,
  recorded: 13.4,
  level: 12,
  known: true,
  several: false,
};

test('the change is the interface level less the recorded level', () => {
  expect(driveNote(amp)).toBe('−1.4 dB into this capture.');
  expect(driveNote({ ...amp, level: 13.42 })).toBe('0 dB into this capture.');
});
test('the guitar trim and an assumed level are said, never hidden', () => {
  expect(driveNote({ ...amp, known: false, trim: -3.5 })).toBe(
    '−1.4 dB into this capture. Your guitar’s trim is on top: −3.5 dB. Assumes +12 dBu, because your interface’s level isn’t set.',
  );
});
test('a capture without a stored level is never called matched', () => {
  const unknown = { ...amp, recorded: undefined };
  expect(matched(amp)).toBe(true);
  expect(matched(unknown)).toBe(false);
  expect(matched({ ...amp, on: false })).toBe(false);
  expect(driveNote(unknown)).toContain('nothing changes');
});
