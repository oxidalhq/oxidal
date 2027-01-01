// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { pitchControls, plainValue, typedValue } from './plugin';

const knob = (symbol: string, value: number, max = 1) => ({
  symbol,
  name: symbol,
  kind: 'range' as const,
  min: 0,
  max,
  value,
});

it('shows Oxidal Pitch in percent, and Off where a knob does nothing', () => {
  const [tone, mix, keep] = pitchControls('urn:oxidal:plugin:pitch#stereo', [
    knob('tonality', 20000, 20000),
    knob('mix', 0.25),
    knob('keep_tone', 0),
  ]);
  expect(tone).toMatchObject({ name: 'Tonality', display: 'Off' });
  expect(mix!.display).toBe('25 %');
  expect(keep!.display).toBe('Off');
  // No mix is still a mix, and a turned-down Tonality keeps its own unit.
  expect(plainValue(mix!, 0)).toBe('0 %');
  expect(plainValue(tone!, 8000)).toBeUndefined();
});

it('reads a typed value the way it is shown', () => {
  expect(typedValue({ percent: true }, '50 %')).toBe(0.5);
  expect(typedValue({ offAt: 20000 }, 'off')).toBe(20000);
  expect(typedValue({}, '1.5 dB')).toBe(1.5);
  expect(typedValue({ percent: true }, 'loud')).toBeNull();
});
