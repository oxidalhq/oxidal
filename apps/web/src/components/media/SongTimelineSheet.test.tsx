// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  type MediaAsset,
  type PlayerSnapshot,
  type SaveSongTimeline,
  songTimeline,
  type SongTimelineView,
} from '../../api';
import { publishPlayer } from '../../lib/playerFeed';
import { type SessionMedia, SessionMediaContext } from './sessionMedia';
import { SessionMediaProvider } from './SessionMediaProvider';
import { SongTimelineSheet, TimelineSaveStatus } from './SongTimelineSheet';
import { TimelineDraftContext, TimelineDrafts } from './timelineDrafts';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  currentSplit: vi.fn(async () => null),
  mediaLibrary: vi.fn(async () => ({
    assets: [],
    quarantined: [],
    usedBytes: 0,
  })),
  monitoring: vi.fn(async () => ({ sequence: 1 })),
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

function open(drafts = new TimelineDrafts()) {
  const media = {
    ready: true,
    player,
    receivedAt: 0,
    shown: 'paused',
    refusal: '',
    send: vi.fn(async () => true),
  } as unknown as SessionMedia;
  const sheet = (visible: boolean, notice = '') => (
    <SessionMediaContext value={{ ...media, notice }}>
      <TimelineDraftContext value={drafts}>
        {visible ? (
          <SongTimelineSheet onClose={() => close()} />
        ) : (
          <TimelineSaveStatus asset="song" />
        )}
      </TimelineDraftContext>
    </SessionMediaContext>
  );
  const { rerender, unmount } = render(sheet(true));
  const close = () => rerender(sheet(false));
  return {
    close,
    reopen: (notice = '') => rerender(sheet(true, notice)),
    unmount,
  };
}

function delayedResponse() {
  let resolve!: (value: SongTimelineView) => void;
  let reject!: (cause: Error) => void;
  const response = new Promise<SongTimelineView>((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  vi.mocked(songTimeline).mockReturnValueOnce(response);
  return { resolve, reject };
}

/** A disposable song shared by two screens, with the device's revision check. */
function song() {
  let current = view();
  function write(save: SaveSongTimeline) {
    if (save.expected !== current.timeline.revision)
      throw new Error('This timeline changed on another screen');
    current = view(save.changes, save.expected + 1);
    current.timeline.following = save.following;
    return current;
  }
  vi.mocked(songTimeline).mockImplementation(async (_, save) =>
    save ? write(save) : current,
  );
  return { read: () => current.timeline, write };
}

const clips = () =>
  within(screen.getByRole('group', { name: 'Clips' })).getAllByRole('button');
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const follow = () =>
  screen.getByRole('switch', { name: 'Follow the timeline' });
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
  vi.mocked(songTimeline).mockReset();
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

it('drains edits across two closes in order, then reads the saved song on reopen', async () => {
  const device = song();
  const editor = open();
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  const first = delayedResponse();
  editor.close();
  expect(screen.getByRole('status')).toHaveTextContent('Saving timeline');
  expect(saves()).toHaveLength(1);
  editor.reopen();
  expect(clips()).toHaveLength(2);
  click('Rest');
  fireEvent.click(follow());
  editor.close();
  expect(saves()).toHaveLength(1);
  await act(async () => first.resolve(device.write(saves()[0]!)));
  expect(saves().map((save) => save.expected)).toEqual([4, 5]);
  expect(device.read()).toMatchObject({
    revision: 6,
    following: false,
    changes: [{ rest: false }, { atMs: 60_000, rest: true }],
  });
  expect(screen.getByRole('status')).toHaveTextContent(
    'Timeline saved as revision 6',
  );
  editor.reopen();
  expect(await screen.findByRole('button', { name: 'Rest' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(follow()).not.toBeChecked();
  expect(clips()).toHaveLength(2);
  expect(songTimeline).toHaveBeenLastCalledWith('song');
});

it('keeps the newest edit after a cancelled save, with no replay until retry', async () => {
  const device = song();
  const editor = open();
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  const first = delayedResponse();
  editor.close();
  editor.reopen();
  click('Rest');
  editor.close();
  await act(async () => first.reject(new Error('AbortError')));
  expect(screen.getByRole('alert')).toHaveTextContent('Timeline not saved');
  editor.reopen();
  expect(screen.getByRole('alert')).toHaveTextContent('cancelled');
  expect(clips()).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Rest' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(follow());
  editor.close();
  editor.reopen();
  expect(saves()).toHaveLength(1);
  expect(device.read().revision).toBe(4);
  click('Retry save');
  await screen.findByText('Timeline saved as revision 5.');
  expect(saves().map((save) => save.expected)).toEqual([4, 4]);
  expect(device.read()).toMatchObject({
    following: false,
    changes: [{ rest: false }, { rest: true }],
  });
  editor.close();
  editor.reopen();
  await screen.findByRole('button', { name: 'Split' });
  expect(follow()).not.toBeChecked();
  expect(clips()).toHaveLength(2);
});

it('compares two screens after a late rejection and reloads only on explicit discard', async () => {
  const device = song();
  const first = new TimelineDrafts();
  const editor = open(first);
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  click('Sound');
  click('Lead');
  const late = delayedResponse();
  editor.close();
  editor.unmount();

  const other = open();
  fireEvent.click(await screen.findByRole('button', { name: 'Rest' }));
  other.close();
  await screen.findByText('Timeline saved as revision 5.');
  other.unmount();
  await act(async () =>
    late.reject(new Error('This timeline changed on another screen')),
  );

  const recovered = open(first);
  expect(await screen.findByRole('alert')).toHaveTextContent('another screen');
  expect(clips()).toHaveLength(2);
  click('Compare with device');
  const saved = await screen.findByRole('region', {
    name: 'Device revision 5',
  });
  const local = screen.getByRole('region', {
    name: 'Your draft from revision 4',
  });
  expect(saved).toHaveTextContent('Rest');
  expect(local).toHaveTextContent('1:00 · Glass Clean · Lead');
  expect(saves()).toHaveLength(2);
  recovered.close();
  recovered.reopen();
  expect(clips()).toHaveLength(2);
  expect(device.read().changes).toMatchObject([{ rest: true }]);
  click('Compare with device');
  fireEvent.click(
    await screen.findByRole('button', { name: 'Discard draft and reload' }),
  );
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(clips()).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Rest' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(saves()).toHaveLength(2);
});

it('checks the compared revision again before replacing a device copy', async () => {
  const device = song();
  const editor = open();
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  device.write({ expected: 4, changes: [], following: false });
  editor.close();
  await screen.findByRole('alert');
  editor.reopen();
  click('Compare with device');
  const replace = await screen.findByRole('button', {
    name: 'Replace revision 5 with my draft',
  });
  device.write({ expected: 5, changes: [], following: true });
  fireEvent.click(replace);
  expect(await screen.findByRole('alert')).toHaveTextContent('another screen');
  expect(device.read().revision).toBe(6);
  expect(clips()).toHaveLength(2);
  click('Compare with device');
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Replace revision 6 with my draft',
    }),
  );
  await screen.findByText('Timeline saved as revision 7.');
  expect(device.read().changes).toEqual(saves()[0]!.changes);
  expect(saves().map((save) => save.expected)).toEqual([4, 5, 6]);
});

it('shows a live player warning without refreshing or replacing a failed draft', async () => {
  const warning = 'The lead preset is unavailable.';
  vi.mocked(songTimeline).mockImplementation(async (_, save) => {
    if (save) throw new Error('Storage is full');
    return view();
  });
  const editor = open();
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  editor.reopen(warning);
  expect(screen.getByRole('alert')).toHaveTextContent(warning);
  expect(songTimeline).toHaveBeenCalledTimes(1);
  expect(clips()).toHaveLength(2);
  await screen.findByText(/Storage is full/);
  expect(screen.getAllByRole('alert')).toHaveLength(2);
  editor.reopen('');
  expect(screen.getByRole('alert')).toHaveTextContent('Storage is full');
  expect(songTimeline).toHaveBeenCalledTimes(2);
  expect(clips()).toHaveLength(2);
});

it('keeps the active player warning after the banner expires and clears it on recovery', async () => {
  vi.mocked(songTimeline).mockResolvedValue({
    ...view(),
    notice: 'An old warning',
  });
  const renderPlayer = (visible: boolean) => (
    <SessionMediaProvider>
      {visible && <SongTimelineSheet onClose={() => {}} />}
    </SessionMediaProvider>
  );
  const session = render(renderPlayer(false));
  const previous = { ...player, stems: null, notice: 'Lead is unavailable' };
  vi.useFakeTimers();
  try {
    act(() => publishPlayer(previous));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8100);
    });
  } finally {
    vi.useRealTimers();
  }
  session.rerender(renderPlayer(true));
  await screen.findByRole('button', { name: 'Split' });
  const playhead = screen.getByRole('group', { name: 'Timeline at playhead' });
  expect(playhead).toHaveTextContent('Playback warning');
  expect(playhead).not.toHaveTextContent('Glass Clean');
  expect(screen.getByRole('alert')).toHaveTextContent('Lead is unavailable');
  act(() =>
    publishPlayer({ ...previous, revision: 4, notice: 'Another cue failed' }),
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Another cue failed');
  act(() => publishPlayer({ ...previous, revision: 5, notice: null }));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(playhead).toHaveTextContent('Glass Clean');
  expect(songTimeline).toHaveBeenCalledTimes(1);
});

it('ignores a late read after closing and lets the player refresh missing presets', async () => {
  const earlier = delayedResponse();
  const editor = open();
  editor.close();
  vi.mocked(songTimeline).mockResolvedValueOnce({ ...view(), presets: [] });
  editor.reopen();
  await screen.findByRole('button', { name: 'Reload presets' });
  await act(async () => earlier.resolve(view()));
  expect(screen.queryByRole('button', { name: 'Split' })).toBeNull();
  vi.mocked(songTimeline).mockRejectedValueOnce(new Error('Offline'));
  click('Reload presets');
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
  vi.mocked(songTimeline).mockResolvedValueOnce(view());
  click('Retry opening');
  expect(await screen.findByRole('button', { name: 'Split' })).toBeVisible();
  expect(saves()).toHaveLength(0);
});

it('keeps a newer draft when a comparison fails or returns after a retry', async () => {
  const device = song();
  const editor = open();
  vi.mocked(songTimeline).mockRejectedValueOnce(new Error('Offline'));
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  editor.close();
  await screen.findByRole('alert');
  editor.reopen();
  vi.mocked(songTimeline).mockRejectedValueOnce(new Error('Read failed'));
  click('Compare with device');
  await screen.findByText(/Read failed/);
  expect(clips()).toHaveLength(2);
  const late = delayedResponse();
  click('Compare with device');
  click('Rest');
  click('Retry save');
  await screen.findByText('Timeline saved as revision 5.');
  await act(async () => late.resolve(view()));
  expect(
    screen.queryByRole('button', { name: 'Discard draft and reload' }),
  ).toBeNull();
  expect(device.read().changes).toMatchObject([
    { rest: false },
    { rest: true },
  ]);
  expect(clips()).toHaveLength(2);
});

it('recovers the original song from a mix and refuses a stale save response', async () => {
  const device = song();
  const drafts = new TimelineDrafts();
  const editor = open(drafts);
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  vi.mocked(songTimeline).mockResolvedValueOnce(view());
  editor.close();
  await screen.findByRole('alert');
  editor.unmount();
  await drafts.open('rendered-mix');
  expect(drafts.status('rendered-mix')).toBe('failed');
  drafts.close('rendered-mix');
  open(drafts);
  expect(screen.getByRole('alert')).toHaveTextContent('did not confirm');
  expect(clips()).toHaveLength(2);
  click('Retry save');
  await screen.findByText('Timeline saved as revision 5.');
  expect(drafts.status('rendered-mix')).toBe(5);
  expect(device.read().changes).toEqual(saves()[0]!.changes);
});

it('checks the reviewed revision before discarding a draft, including after a read failure', async () => {
  const device = song();
  const editor = open();
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  device.write({ expected: 4, changes: [], following: false });
  editor.close();
  await screen.findByRole('alert');
  editor.reopen();
  click('Compare with device');
  const discard = await screen.findByRole('button', {
    name: 'Discard draft and reload',
  });
  device.write({ expected: 5, changes: [], following: true });
  fireEvent.click(discard);
  await screen.findByRole('region', { name: 'Device revision 6' });
  expect(clips()).toHaveLength(2);
  vi.mocked(songTimeline).mockRejectedValueOnce(new Error('Offline'));
  click('Discard draft and reload');
  await screen.findByText(/Offline/);
  expect(clips()).toHaveLength(2);
  expect(saves()).toHaveLength(1);
});

it('shows the original song’s failed save beside a newly cued mix without opening its editor', async () => {
  song();
  const drafts = new TimelineDrafts();
  const editor = open(drafts);
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  const late = delayedResponse();
  editor.close();
  editor.unmount();
  const track = {
    id: 'mix',
    provenance: { splitMix: { source: 'song' } },
  } as unknown as MediaAsset;
  render(
    <TimelineDraftContext value={drafts}>
      <TimelineSaveStatus asset={track.id} track={track} />
    </TimelineDraftContext>,
  );
  expect(screen.getByRole('status')).toHaveTextContent('Saving timeline');
  await act(async () => late.reject(new Error('Offline')));
  expect(screen.getByRole('alert')).toHaveTextContent('Timeline not saved');
  expect(songTimeline).toHaveBeenCalledTimes(2);
});

it('retains unloaded preset details for an undo during a save', async () => {
  const original = { id: 'other', name: 'Other', revision: 'old' };
  const before = view();
  before.presets.push({ preset: original, loaded: false, scenes: [] });
  vi.mocked(songTimeline).mockResolvedValueOnce(before);
  const drafts = new TimelineDrafts();
  await drafts.open('song');
  const base = {
    id: 'a',
    at: 0,
    preset: preset.id,
    scene: '',
    room: {},
    rest: false,
    fade: 0,
  };
  const delayed = delayedResponse();
  drafts.edit('song', [base], true);
  drafts.close('song');
  await drafts.open('song');
  drafts.edit('song', [{ ...base, preset: original.id }], true);
  vi.mocked(songTimeline).mockImplementationOnce(async (_, save) =>
    view(save!.changes, 6),
  );
  delayed.resolve(view(saves()[0]!.changes, 5));
  await waitFor(() => expect(drafts.status('song')).toBe(6));
  expect(saves()[1]).toMatchObject({
    expected: 5,
    changes: [{ preset: original }],
  });
  drafts.close('song');
});

it('preserves the saved Morph version across a split and clears the target on a scene change', async () => {
  const device = song();
  const original = { ...preset, revision: 'r1' };
  device.write({
    expected: 4,
    following: true,
    changes: [
      {
        id: 'lead',
        atMs: 0,
        scene: 's1',
        preset: original,
        morphTarget: 's2',
        room: [],
        rest: false,
        fadeMs: 900,
      },
    ],
  });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Split' }));
  click('Sound');
  expect(screen.getByRole('button', { name: 'Morph to Lead' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  click('Lead');
  await waitFor(() => expect(device.read().revision).toBe(6));
  expect(device.read().changes[0]).toMatchObject({
    preset: original,
    scene: 's1',
    morphTarget: 's2',
    fadeMs: 900,
  });
  expect(device.read().changes[1]).toMatchObject({
    preset: original,
    scene: 's2',
  });
  expect(device.read().changes[1]).not.toHaveProperty('morphTarget');
});
