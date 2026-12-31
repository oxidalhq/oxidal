// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { PluginControl } from '@oxidal/design-system/patterns/plugin-panel';

import { atTempo } from './tempoSync';

const ECHO = 'urn:oxidal:plugin:echo#stereo';
const MOTION = 'urn:oxidal:plugin:motion#mono';
const WAH = 'urn:oxidal:plugin:wah#stereo';
const control = (
  symbol: string,
  value: number,
  min = 0,
  max = 1,
): PluginControl => ({
  symbol,
  name: symbol,
  kind: 'range',
  value,
  min,
  max,
  display: `saved ${value}`,
});
const echo = (sync: number, division = 6) => [
  control('time', 380, 20, 4000),
  control('sync', sync),
  control('bpm', 120, 40, 240),
  control('division', division, 0, 12),
];
const time = (...args: Parameters<typeof atTempo>) =>
  atTempo(...args).find((c) => c.symbol === 'time')!;

it('shows the time that an Echo plays while it follows the tempo', () => {
  // A quarter note at 90 BPM, as measured on the device.
  expect(time(ECHO, echo(1), { bpm: 90 }).value).toBeCloseTo(666.7, 1);
  expect(time(ECHO, echo(1), { bpm: 90 }).name).toBe('time · tempo');
  expect(time(ECHO, echo(1), { bpm: 90 }).display).toBeUndefined();
  // Without a device tempo it uses its own.
  expect(time(ECHO, echo(1), null).value).toBe(500);
  // The note chosen for Tap replaces the preset's.
  const dotted = { bpm: 120, tapNote: 'dotted_eighth' } as const;
  expect(time(ECHO, echo(1), dotted).value).toBe(375);
  // Four bars at 40 BPM is longer than Echo can hold.
  expect(time(ECHO, echo(1, 0), { bpm: 40 }).value).toBe(4000);
});

it('leaves a free Echo and other effects as they are', () => {
  const free = echo(0);
  expect(atTempo(ECHO, free, { bpm: 90 })).toBe(free);
  const other = echo(1);
  expect(atTempo('urn:other', other, { bpm: 90 })).toBe(other);
});

it.each([MOTION, WAH])(
  'shows the rate that %s plays, whatever the note for Tap',
  (uri) => {
    const motion = [control('rate', 0.8, 0.05, 12), ...echo(1).slice(1)];
    const played = atTempo(uri, motion, { bpm: 90, tapNote: 'eighth' });
    expect(played.find((c) => c.symbol === 'rate')?.value).toBeCloseTo(1.5);
  },
);
