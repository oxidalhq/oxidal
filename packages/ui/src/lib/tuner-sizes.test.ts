// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { savedTunerSize, tunerSizes, tunerSizeStyle } from './tuner-sizes';

it('opens Large unless a known size was saved', () => {
  expect(savedTunerSize(null)).toBe('Large');
  expect(savedTunerSize('Huge')).toBe('Large');
  expect(savedTunerSize('toString')).toBe('Large');
  for (const size of Object.keys(tunerSizes))
    expect(savedTunerSize(size)).toBe(size);
});

it('scales from 100 to 175 percent', () => {
  expect(tunerSizeStyle('Small')).toEqual({ '--tuner-scale': 1 });
  expect(tunerSizeStyle('XL')).toEqual({ '--tuner-scale': 1.75 });
});
