// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { sectionTiming } from './sectionTiming';

const track = {
  id: 'song',
  title: 'Demo',
  rate: 48000,
  frames: 480000,
  channels: 2,
  trimDb: 0,
};
const marker = {
  asset: 'song',
  name: 'Intro',
  rate: track.rate,
  frames: track.frames,
  a: 0,
};
const loop = { ...marker, a: 48000, b: 96000, name: 'Chorus', scene: 'Lead' };

it('highlights only the current source frames and keeps the end exclusive', () => {
  const cues = [loop, marker];
  expect(sectionTiming(cues, track, 47999)).toMatchObject({
    current: marker,
    next: loop,
  });
  expect(sectionTiming(cues, track, 48000).current).toEqual(loop);
  expect(sectionTiming(cues, track, 96000).current).toBeUndefined();
  expect(cues[0]).toBe(loop);
});
it('shares the source timeline only with a matching mix', () => {
  const mix = { ...track, id: 'mix' };
  expect(sectionTiming([loop], mix, 50000).available).toEqual([]);
  expect(sectionTiming([loop], mix, 50000, 'song').current).toEqual(loop);
  for (const changed of [
    { ...mix, frames: 480001 },
    { ...mix, rate: 44100 },
  ]) {
    expect(sectionTiming([loop], changed, 50000, 'song')).toMatchObject({
      unavailable: 1,
      available: [],
    });
  }
});
it('keeps overlapping ranges available for manual recall without guessing the active scene', () => {
  const result = sectionTiming(
    [loop, { ...loop, a: 51000, name: 'Chorus 2' }],
    track,
    60000,
  );
  expect(result.current).toBeUndefined();
  expect(result.overlap).toBe(true);
  expect(result.available).toHaveLength(2);
});
