// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  type PlayerSnapshot,
  songTimeline,
  type SongTimelineView,
} from '../../api';
import { type SessionMedia, SessionMediaContext } from './sessionMedia';
import { SongTimelineSheet } from './SongTimelineSheet';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  songTimeline: vi.fn(),
  songView: vi.fn(async () => ({ source: 'song', splits: [], mixes: [] })),
  songPeaks: vi.fn(async (_: string, from: number, to: number) => ({
    from,
    to,
    peaks: [90],
  })),
  protectState: vi.fn(async () => ({ on: false })),
}));

const preset = { id: 'glass', name: 'Glass Clean', revision: 'r2' };
const view = (
  changes: SongTimelineView['timeline']['changes'] = [],
  revision = 4,
): SongTimelineView => ({
  source: 'song',
  timeline: { revision, following: true, changes },
  presets: [
    {
      preset,
      scenes: [
        { id: 's1', name: 'Clean' },
        { id: 's2', name: 'Lead' },
      ],
      loaded: true,
    },
  ],
  playing: { preset: 'glass', scene: 's1' },
  notice: null,
});
const player = {
  state: 'paused',
  frame: 48000 * 60,
  repeat: false,
  levelDb: -6,
  order: ['song'],
  revision: 3,
  underruns: 0,
  track: {
    id: 'song',
    title: 'Rehearsal 01',
    frames: 48000 * 222,
    rate: 48000,
    channels: 2,
    trimDb: 0,
  },
  stems: {
    source: 'song',
    split: 'x',
    roles: ['vocals', 'guitar'],
    recipe: {},
  },
} as unknown as PlayerSnapshot;

function open(onClose = () => {}) {
  const media = {
    ready: true,
    player,
    receivedAt: 0,
    shown: 'paused',
    refusal: '',
    send: vi.fn(async () => true),
  } as unknown as SessionMedia;
  return render(
    <SessionMediaContext value={media}>
      <SongTimelineSheet onClose={onClose} />
    </SessionMediaContext>,
  );
}
const saves = () =>
  vi.mocked(songTimeline).mock.calls.flatMap(([, save]) => save ?? []);

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('saves a split, a scene and a quieter guitar as one timeline', async () => {
  vi.mocked(songTimeline).mockImplementation(async (_, save) =>
    save ? view(save.changes, save.expected + 1) : view(),
  );
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sound' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lead' }));
  fireEvent.click(screen.getByRole('button', { name: 'Track' }));
  fireEvent.click(
    within(
      screen.getByRole('radiogroup', { name: 'Guitar in the track' }),
    ).getByRole('radio', { name: '−12 dB' }),
  );
  await waitFor(() => expect(saves()).toHaveLength(1));
  const [save] = saves();
  expect(save).toMatchObject({ expected: 4, following: true });
  expect(save!.changes).toEqual([
    expect.objectContaining({ atMs: 0, preset, scene: 's1', room: [] }),
    expect.objectContaining({
      atMs: 60_000,
      preset,
      scene: 's2',
      room: [{ role: 'guitar', db: -12 }],
      rest: false,
      fadeMs: 0,
    }),
  ]);
});

it('keeps the last edit when the editor closes at once', async () => {
  vi.mocked(songTimeline).mockImplementation(async (_, save) =>
    save ? view(save.changes, save.expected + 1) : view(),
  );
  const { unmount } = open();
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  unmount();
  await waitFor(() => expect(saves()).toHaveLength(1));
});

it('says when another screen changed the song, and can reload it', async () => {
  vi.mocked(songTimeline).mockImplementation(async (_, save) => {
    if (save) throw new Error('This timeline changed on another screen');
    return view();
  });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Reload the timeline' }));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(
    within(screen.getByRole('group', { name: 'Clips' })).getAllByRole('button'),
  ).toHaveLength(1);
});
