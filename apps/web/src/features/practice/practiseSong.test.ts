// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { beforeEach, expect, it, vi } from 'vitest';

import { setOrder, type SheetLinks, songLinks, songView } from '../../api';
import { playScenes } from '../../presetChoices';
import { songOfEntry, songOfSheet } from './practiseSong';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  recallOccurrence: vi.fn(),
  setOrder: vi.fn(),
  songLinks: vi.fn(async () => ({ links: [] })),
  songView: vi.fn(),
}));
vi.mock('../../presetChoices', () => ({
  playScenes: vi.fn(),
  playTone3000: vi.fn(),
}));

const sheet = { id: 'ferry-sheet', title: 'Ferry' };
const preset = { kind: 'rig' as const, id: 'ferry-rig' };
const link = (target: unknown, available = true) =>
  ({ sheet: sheet.id, target, available }) as SheetLinks['links'][number];
const row = (settings: object) =>
  ({
    entry: { id: 'e1', preset, settings },
    content: 'ferry-rig',
    name: 'Ferry rig',
  }) as never;
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(setOrder).mockResolvedValue({
    revision: 'r1',
    entries: [],
  } as never);
  vi.mocked(songLinks).mockResolvedValue({ links: [] } as never);
});

it('cues the saved mix a set list song uses, not its whole track', async () => {
  vi.mocked(songView).mockResolvedValue({
    mixes: [{ id: 'no-guitar', asset: 'mix-file' }],
  } as never);
  const song = songOfEntry(row({ track: 'ferry', mix: 'no-guitar' }), 'r1');
  await expect(song.track?.()).resolves.toBe('mix-file');
});

it('prefers the set list song that uses the sheet', async () => {
  vi.mocked(setOrder).mockResolvedValue({
    revision: 'r1',
    entries: [
      row({ sheet: sheet.id, track: 'ferry', tempo: { bpm_tenths: 840 } }),
    ],
  } as never);
  const found = await songOfSheet(sheet, [link({ kind: 'preset', preset })]);
  expect(found).toMatchObject({ song: { name: 'Ferry rig', ownTempo: true } });
});

it('uses the linked preset and its own backing link', async () => {
  vi.mocked(songLinks).mockResolvedValue({
    links: [{ target: { scope: 'rig', preset }, asset: 'ferry-mix' }],
  } as never);
  const found = await songOfSheet(sheet, [link({ kind: 'preset', preset })]);
  if (found === 'stay') throw new Error('expected a song');
  await expect(found.song.track?.()).resolves.toBe('ferry-mix');
  await found.song.load?.(false);
  expect(playScenes).toHaveBeenCalledExactlyOnceWith('ferry-rig');
});

it('keeps the playing preset when only a track is linked', async () => {
  const found = await songOfSheet(sheet, [
    link({ kind: 'track', asset: 'ferry' }),
  ]);
  expect(found).toMatchObject({ trackOnly: 'ferry' });
  expect(found !== 'stay' && found.song.load).toBeUndefined();
});

it('says what to link when the sheet has nothing available', async () => {
  await expect(
    songOfSheet(sheet, [link({ kind: 'track', asset: 'gone' }, false)]),
  ).rejects.toThrow('Link Ferry to a preset or a backing track first');
});
