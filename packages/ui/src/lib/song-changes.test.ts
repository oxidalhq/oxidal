// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import {
  changeAt,
  changePart,
  fineTime,
  readTime,
  removeClip,
  type SongChange,
  splitAt,
  stepFor,
  whoPlays,
} from './song-changes';

const ids = () => {
  let n = 0;
  return () => `new${n++}`;
};
const start = { preset: 'glass', scene: 'Clean' };
const at = (time: number, scene: string): SongChange => ({
  id: scene,
  at: time,
  preset: 'glass',
  scene,
  room: {},
  rest: false,
  fade: 0,
});

it('gives a part its own change and returns to the sound that was there', () => {
  const { id, changes } = changePart(
    [at(0, 'Rhythm')],
    { from: 180, to: 240 },
    300,
    start,
    ids(),
  );
  expect(changes.map((c) => c.at)).toEqual([0, 180, 240]);
  expect(changes[1]!.id).toBe(id);
  const edited = changes.map((c) =>
    c.id === id ? { ...c, scene: 'Lead' } : c,
  );
  expect([10, 200, 250].map((t) => changeAt(edited, t)!.scene)).toEqual([
    'Rhythm',
    'Lead',
    'Rhythm',
  ]);
});

it('fills in the start of an empty song, and adds no return at its end', () => {
  const { changes } = changePart([], { from: 200, to: 300 }, 300, start, ids());
  expect(changes.map((c) => [c.at, c.scene])).toEqual([
    [0, 'Clean'],
    [200, 'Clean'],
  ]);
});

it('replaces changes inside the part and keeps the one that ends it', () => {
  const { changes } = changePart(
    [at(0, 'A'), at(100, 'B'), at(150, 'C'), at(200, 'D')],
    { from: 90, to: 200 },
    300,
    start,
    ids(),
  );
  expect(changes.map((c) => [c.at, c.scene])).toEqual([
    [0, 'A'],
    [90, 'A'],
    [200, 'D'],
  ]);
  const early = changePart(
    [at(0, 'A'), at(100, 'B'), at(150, 'C')],
    { from: 90, to: 180 },
    300,
    start,
    ids(),
  );
  expect(changeAt(early.changes, 190)!.scene).toBe('C');
});

it('says which parts are muted and which are turned down', () => {
  const says = (room: SongChange['room'], rest = false) =>
    whoPlays({ room, rest });
  expect(says({})).toBe('The track plays every part');
  expect(says({ Guitar: 'mute' })).toBe('You play guitar');
  expect(says({ Guitar: -12 })).toBe('Guitar at −12 dB');
  expect(says({ Vocals: -6, Guitar: 'mute' })).toBe(
    'You play guitar · vocals at −6 dB',
  );
  expect(says({ Guitar: 'mute' }, true)).toBe('Your guitar is silent');
});

it('splits the clip under the line and closes the gap after removing', () => {
  const two = splitAt([at(0, 'A')], 60, 'cut')!;
  expect(two.map((c) => [c.at, c.scene])).toEqual([
    [0, 'A'],
    [60, 'A'],
  ]);
  expect(splitAt(two, 60.05, 'x')).toBeNull();
  expect(splitAt(two, 0, 'x')).toBeNull();
  expect(removeClip(two, 'A').map((c) => [c.id, c.at])).toEqual([['cut', 0]]);
  expect(removeClip([at(0, 'A')], 'A')).toEqual([]);
});

it('shows and reads times to the millisecond', () => {
  expect([180, 180.25, 59.9996].map((t) => fineTime(t))).toEqual([
    '3:00',
    '3:00.250',
    '1:00',
  ]);
  expect(fineTime(180, true)).toBe('3:00.000');
  expect(['3:00.25', '180,5', '7', 'soon'].map(readTime)).toEqual([
    180.25,
    180.5,
    7,
    undefined,
  ]);
  expect([2.7, 25, 640, 2000].map(stepFor)).toEqual([0.5, 0.05, 0.002, 0.001]);
});
