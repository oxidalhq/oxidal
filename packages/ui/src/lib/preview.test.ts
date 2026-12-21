// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { shortValue } from './preview';

it('writes values as short as they can be read', () => {
  expect(shortValue({ value: 8000, unit: 'Hz' })).toBe('8 kHz');
  expect(shortValue({ value: 2500, unit: 'Hz' })).toBe('2.5 kHz');
  expect(shortValue({ value: 80, unit: 'Hz' })).toBe('80 Hz');
  expect(shortValue({ value: -48, unit: 'dB' })).toBe('-48 dB');
  expect(shortValue({ value: 5 })).toBe('5.0');
  expect(shortValue({ value: 6.5, unit: 'dB' })).toBe('6.5 dB');
});

it('keeps a second digit below 1 so a card agrees with its graph', () => {
  expect(shortValue({ value: 0.05, step: 0.01, unit: 'Hz' })).toBe('0.05 Hz');
  expect(shortValue({ value: 0.8, step: 0.01, unit: 'Hz' })).toBe('0.80 Hz');
  expect(shortValue({ value: 0, step: 0.1, unit: '%' })).toBe('0 %');
});
