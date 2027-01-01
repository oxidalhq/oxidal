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
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  type MediaAsset,
  mediaLibrary,
  type Monitoring,
  monitoring,
  playerCommand,
  type PlayerSnapshot,
  practiceTiming,
  protectState,
  setPlayerOrder,
} from '../../api';
import { PhoneMiniPlayer } from '../../features/dock/AppDock';
import { DeviceError } from '../../lib/friendlyError';
import { publishPlayer } from '../../lib/playerFeed';
import { useMonitorFeed } from '../../monitorFeed';
import { BackingTracks } from './BackingTracks';
import { PerformPlayerRow } from './PerformPlayerRow';
import { BackingPanelBody, MediaSheets } from './PlayerSheet';
import {
  type SessionMedia,
  SessionMediaContext,
  useSessionMedia,
} from './sessionMedia';
import { SessionMediaProvider } from './SessionMediaProvider';
import { TimelineDraftContext, TimelineDrafts } from './timelineDrafts';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  mediaLibrary: vi.fn(),
  monitoring: vi.fn(),
  playerCommand: vi.fn(),
  practiceTiming: vi.fn(async () => null),
  protectState: vi.fn(),
  setPlayerOrder: vi.fn(),
}));

const asset = (id: string, title: string, seconds: number): MediaAsset => ({
  id,
  title,
  kind: 'backing',
  schema: 1,
  created_at: `2026-11-11T10:00:0${id.length}Z`,
  playback: { trim_db: -6.2 },
  source: {
    bytes: 8_700_000,
    channels: 2,
    codec: 'mp3',
    container: 'mp3',
    file: 'original.mp3',
    frames: 44100 * seconds,
    lossy: true,
    rate: 44100,
    sha256: 'x',
  },
  renders: [
    {
      channels: 2,
      file: 'play-48000.f32',
      frames: 48000 * seconds,
      rate: 48000,
      sha256: 'y',
      loudness_lufs: -11.8,
      peak_dbfs: -0.4,
    },
  ],
});
const tracks = [
  asset('t1', 'Rehearsal 01', 222),
  asset('t2', 'Rehearsal 02', 245),
];
const snapshot = (
  state: PlayerSnapshot['state'],
  seconds = 72,
  extra: Partial<PlayerSnapshot> = {},
): PlayerSnapshot => ({
  state,
  frame: 48000 * seconds,
  repeat: false,
  levelDb: -6,
  order: ['t1', 't2'],
  revision: 3,
  underruns: 0,
  track:
    state === 'empty'
      ? null
      : {
          id: 't1',
          title: 'Rehearsal 01',
          frames: 48000 * 222,
          rate: 48000,
          channels: 2,
          trimDb: -6.2,
        },
  ...extra,
});

function media(overrides: Partial<SessionMedia> = {}): SessionMedia {
  const player = overrides.player ?? snapshot('ready', 0);
  return {
    ready: true,
    player,
    receivedAt: 0,
    shown: player.track ? player.state : 'empty',
    muted: false,
    slow: false,
    pending: false,
    refusal: '',
    clearRefusal: vi.fn(),
    notice: '',
    send: vi.fn(async () => true),
    library: { assets: tracks, quarantined: [], usedBytes: 0 },
    libraryError: '',
    refreshLibrary: vi.fn(),
    tracks,
    uploads: [],
    queue: null,
    sheet: null,
    setSheet: vi.fn(),
    ...overrides,
  };
}
const withMedia = (value: SessionMedia, ui: ReactNode) =>
  render(
    <SessionMediaContext.Provider value={value}>
      {ui}
    </SessionMediaContext.Provider>,
  );

beforeEach(() => {
  vi.mocked(protectState).mockResolvedValue({ on: false });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** A phone: the mini player shows above the bottom tabs. */
function asPhone() {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('max-width'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

it('shows the unsaved timeline on the phone only for its own song', () => {
  asPhone();
  const drafts = new TimelineDrafts();
  vi.spyOn(drafts, 'status').mockImplementation((source) =>
    source === 't1' ? 'failed' : undefined,
  );
  const strip = (id: string) => {
    const player = snapshot('ready');
    return (
      <SessionMediaContext.Provider
        value={media({
          player: { ...player, track: { ...player.track!, id } },
        })}
      >
        <TimelineDraftContext value={drafts}>
          <PhoneMiniPlayer />
        </TimelineDraftContext>
      </SessionMediaContext.Provider>
    );
  };
  const view = render(strip('t1'));
  expect(screen.getByRole('alert')).toHaveTextContent('Timeline not saved');
  expect(screen.getByText('Rehearsal 01')).toBeVisible();
  view.rerender(strip('t2'));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('hides the phone mini player until a track is cued', () => {
  asPhone();
  const view = withMedia(
    media({ player: snapshot('empty') }),
    <PhoneMiniPlayer />,
  );
  expect(screen.queryByRole('group', { name: 'Now playing' })).toBeNull();
  view.rerender(
    <SessionMediaContext.Provider value={{ ...media(), ready: false }}>
      <PhoneMiniPlayer />
    </SessionMediaContext.Provider>,
  );
  expect(screen.queryByRole('group', { name: 'Now playing' })).toBeNull();
});

it.each([
  ['ready', ['Play'], '0:00 / 3:42', 'Ready'],
  ['playing', ['Pause', 'Stop track'], '1:12 / 3:42', null],
  ['paused', ['Play', 'Stop track'], '1:12 / 3:42', 'Paused'],
  ['ended', ['Play again', 'Next'], '3:42 / 3:42', 'Track ended'],
  ['interrupted', ['Resume', 'Stop track'], null, 'Stopped'],
] as const)(
  'shows %s in words on the phone and its transport in the Player',
  (state, buttons, time, words) => {
    asPhone();
    const value = media({ player: snapshot(state) });
    const view = withMedia(value, <PhoneMiniPlayer />);
    const bar = screen.getByRole('group', { name: 'Now playing' });
    if (time) expect(bar).toHaveTextContent(time);
    if (words) expect(bar).toHaveTextContent(words);
    view.unmount();
    withMedia(value, <BackingPanelBody />);
    const group = screen.getByRole('group', {
      name: 'Backing track transport',
    });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(buttons);
    fireEvent.click(within(group).getAllByRole('button')[0]!);
    expect(value.send).toHaveBeenCalledWith({
      kind: state === 'playing' ? 'pause' : 'play',
    });
  },
);

it('explains a silent track and an unplayable one on the phone, and opens the Player', () => {
  asPhone();
  const opened = vi.fn();
  window.addEventListener('oxidal-open-tool', opened);
  const value = media({ player: snapshot('playing'), muted: true });
  const view = withMedia(value, <PhoneMiniPlayer />);
  const bar = screen.getByRole('group', { name: 'Now playing' });
  expect(bar).toHaveTextContent('Output muted');
  fireEvent.click(within(bar).getByText('Rehearsal 01'));
  expect(opened).toHaveBeenCalledTimes(1);
  window.removeEventListener('oxidal-open-tool', opened);
  view.rerender(
    <SessionMediaContext.Provider
      value={media({
        player: snapshot('unavailable', 0, {
          reason: 'Prepared for 44.1 kHz; the audio runs at 48 kHz',
        }),
      })}
    >
      <PhoneMiniPlayer />
    </SessionMediaContext.Provider>,
  );
  expect(screen.getByRole('group', { name: 'Now playing' })).toHaveTextContent(
    'Prepared for 44.1 kHz; the audio runs at 48 kHz',
  );
});

it('stops and unloads the cued track from the phone mini player', () => {
  asPhone();
  const value = media({ player: snapshot('ready', 0) });
  withMedia(value, <PhoneMiniPlayer />);
  fireEvent.click(screen.getByRole('button', { name: 'Clear backing track' }));
  expect(value.send).toHaveBeenCalledWith({ kind: 'clear' });
});

it('full player: seek keys, repeat, level and the refusal', () => {
  const value = media({
    player: snapshot('paused'),
    sheet: { kind: 'player' },
    refusal: 'Start the audio to play the track.',
  });
  withMedia(value, <MediaSheets />);
  const sheet = screen.getByRole('dialog', { name: 'Backing player' });
  expect(within(sheet).getByRole('alert')).toHaveTextContent(
    'Start the audio to play the track.',
  );
  expect(sheet).toHaveTextContent('Stereo · MP3 · 3:42 · Paused');
  expect(sheet).toHaveTextContent('Next up: Rehearsal 02');
  const position = within(sheet).getByRole('slider', { name: 'Position' });
  expect(position).toHaveAttribute(
    'aria-valuetext',
    '1 minute 12 of 3 minutes 42',
  );
  fireEvent.keyDown(position, { key: 'ArrowRight' });
  expect(value.send).toHaveBeenLastCalledWith({
    kind: 'seek_to',
    frame: 48000 * 77,
  });
  fireEvent.keyDown(position, { key: 'PageDown' });
  expect(value.send).toHaveBeenLastCalledWith({
    kind: 'seek_to',
    frame: 48000 * 42,
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Repeat Track' }));
  expect(value.send).toHaveBeenLastCalledWith({
    kind: 'set_repeat',
    repeat: true,
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Next track' }));
  expect(value.send).toHaveBeenLastCalledWith({ kind: 'next' });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Stop track' }));
  expect(value.send).toHaveBeenLastCalledWith({ kind: 'stop' });
  fireEvent.keyDown(within(sheet).getByRole('slider', { name: 'Level' }), {
    key: 'ArrowDown',
  });
  expect(value.send).toHaveBeenLastCalledWith({ kind: 'set_level', db: -7 });
});

it('holds a position preview until release and drops a cancelled seek', () => {
  const value = media({
    player: snapshot('paused'),
    sheet: { kind: 'player' },
  });
  withMedia(value, <MediaSheets />);
  const thumb = screen.getByRole('slider', { name: 'Position' });
  const track = thumb
    .closest('[data-slot="slider"]')!
    .querySelector<HTMLElement>('span[data-orientation]')!;
  track.getBoundingClientRect = () => ({ left: 0, width: 222 }) as DOMRect;
  track.setPointerCapture = vi.fn();
  track.hasPointerCapture = () => true;
  track.releasePointerCapture = vi.fn();
  fireEvent.pointerDown(track, { button: 0, pointerId: 1, clientX: 100 });
  fireEvent.pointerMove(track, { pointerId: 1, clientX: 120 });
  expect(thumb).toHaveAttribute('aria-valuenow', '120');
  expect(value.send).not.toHaveBeenCalled();
  fireEvent.pointerCancel(track, { pointerId: 1 });
  expect(thumb).toHaveAttribute('aria-valuenow', '72');
  expect(value.send).not.toHaveBeenCalled();
  fireEvent.pointerDown(track, { button: 0, pointerId: 2, clientX: 95 });
  fireEvent.pointerMove(track, { pointerId: 2, clientX: 110 });
  fireEvent.pointerUp(track, { pointerId: 2 });
  fireEvent.blur(thumb);
  expect(value.send).toHaveBeenCalledExactlyOnceWith({
    kind: 'seek_to',
    frame: 110 * 48000,
  });
});

it('waveform: seeks once on release, pages by 30 s and moves a loop edge', async () => {
  vi.mocked(practiceTiming).mockResolvedValueOnce({
    source: 'x',
    frames: 48000 * 222,
    rate: 48000,
    bpm: 120,
    beats: [],
    peaks: [0.2, 0.8, 0.5, 0.4],
  } as never);
  const value = media({
    player: snapshot('paused', 72, {
      range: { a: 48000 * 60, b: 48000 * 90 },
    }),
    sheet: { kind: 'player' },
  });
  withMedia(value, <MediaSheets />);
  const edge = await screen.findByRole('slider', { name: 'Loop end' });
  // The waveform is the only position control once it is there.
  const position = screen.getByRole('slider', { name: 'Position' });
  expect(position).toHaveAttribute(
    'aria-valuetext',
    '1 minute 12 of 3 minutes 42',
  );
  position.getBoundingClientRect = () => ({ left: 0, width: 222 }) as DOMRect;
  position.setPointerCapture = vi.fn();
  fireEvent.pointerDown(position, { button: 0, pointerId: 1, clientX: 100 });
  fireEvent.pointerMove(position, { pointerId: 1, clientX: 120 });
  expect(position).toHaveAttribute('aria-valuenow', '120');
  fireEvent.pointerCancel(position, { pointerId: 1 });
  expect(position).toHaveAttribute('aria-valuenow', '72');
  expect(value.send).not.toHaveBeenCalled();
  fireEvent.pointerDown(position, { button: 0, pointerId: 2, clientX: 95 });
  fireEvent.pointerMove(position, { pointerId: 2, clientX: 110 });
  fireEvent.pointerUp(position, { pointerId: 2, clientX: 110 });
  expect(value.send).toHaveBeenCalledExactlyOnceWith({
    kind: 'seek_to',
    frame: 110 * 48000,
  });
  fireEvent.keyDown(position, { key: 'PageUp' });
  expect(value.send).toHaveBeenLastCalledWith({
    kind: 'seek_to',
    frame: 102 * 48000,
  });
  // Holding a key previews; letting go sends the loop once.
  vi.mocked(value.send).mockClear();
  fireEvent.keyDown(edge, { key: 'ArrowRight', shiftKey: true });
  fireEvent.keyDown(edge, { key: 'ArrowRight', shiftKey: true });
  expect(value.send).not.toHaveBeenCalled();
  fireEvent.keyUp(edge, { key: 'ArrowRight' });
  expect(value.send).toHaveBeenCalledExactlyOnceWith({
    kind: 'set_practice_range',
    range: { a: 48000 * 60, b: 48000 * 92 },
  });
});

it('Backing list plays a track, pauses the playing one and opens the cued one', async () => {
  const value = media({
    player: snapshot('playing'),
    sheet: { kind: 'list' },
  });
  withMedia(value, <MediaSheets />);
  fireEvent.click(screen.getByRole('button', { name: 'Pause Rehearsal 01' }));
  expect(value.send).toHaveBeenLastCalledWith({ kind: 'pause' }, 't1');
  fireEvent.click(screen.getByRole('button', { name: 'Play Rehearsal 02' }));
  await waitFor(() =>
    expect(value.send).toHaveBeenLastCalledWith({ kind: 'play' }, 't2'),
  );
  expect(value.send).toHaveBeenCalledWith({ kind: 'cue', asset: 't2' });
  vi.mocked(value.send).mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Open Rehearsal 01' }));
  await waitFor(() =>
    expect(value.setSheet).toHaveBeenCalledWith({ kind: 'player' }),
  );
  expect(value.send).not.toHaveBeenCalled();
});

it('e-paper player: text state, 1 Hz time and step buttons, no drag', () => {
  const value = media({
    player: snapshot('playing'),
    sheet: { kind: 'player' },
    slow: true,
  });
  withMedia(value, <MediaSheets />);
  const sheet = screen.getByRole('dialog', { name: 'Backing player' });
  expect(within(sheet).queryByRole('slider')).toBeNull();
  expect(sheet).toHaveTextContent('PLAYING · Position 1:12 of 3:42');
  expect(sheet).toHaveTextContent('(updates every second)');
  for (const label of ['Previous', 'Back 10 s', 'Pause', 'Fwd 10 s', 'Next'])
    expect(within(sheet).getByRole('button', { name: label })).toBeVisible();
  fireEvent.click(within(sheet).getByRole('button', { name: 'Back 10 s' }));
  expect(value.send).toHaveBeenLastCalledWith({
    kind: 'skip_by',
    seconds: -10,
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Lower level' }));
  expect(value.send).toHaveBeenLastCalledWith({ kind: 'set_level', db: -7 });
});

it('Backing list cues a track; Details shows the facts', () => {
  const value = media({ sheet: { kind: 'list' } });
  const view = withMedia(value, <MediaSheets />);
  const list = screen.getByRole('list', { name: 'Backing list' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  expect(within(list).getByText('Cued')).toBeVisible();
  fireEvent.click(
    within(list).getByRole('button', { name: 'Cue Rehearsal 02' }),
  );
  expect(value.send).toHaveBeenCalledWith({ kind: 'cue', asset: 't2' });
  view.rerender(
    <SessionMediaContext.Provider
      value={media({ sheet: { kind: 'details', asset: 't1' } })}
    >
      <MediaSheets />
    </SessionMediaContext.Provider>,
  );
  const details = screen.getByRole('dialog', {
    name: 'Rehearsal 01 · Details',
  });
  expect(details).toHaveTextContent('MP3 · 8.7 MB · mp3 · lossy');
  expect(details).toHaveTextContent('44.1 kHz · stereo · 3:42');
  expect(details).toHaveTextContent('-11.8 LUFS · peak -0.4 dBFS');
  expect(within(details).getByLabelText('Track trim (dB)')).toHaveValue(-6.2);
  expect(
    within(details).getByRole('link', { name: 'Download original' }),
  ).toHaveAttribute('href', '/api/v1/media/assets/t1/original');
});

it('Perform row: choose a track when empty; transport and Next when playing', () => {
  const empty = media({ player: snapshot('empty') });
  const view = withMedia(empty, <PerformPlayerRow />);
  fireEvent.click(screen.getByRole('button', { name: 'Choose track' }));
  expect(empty.setSheet).toHaveBeenCalledWith({ kind: 'list' });
  const playing = media({ player: snapshot('playing'), muted: true });
  view.rerender(
    <SessionMediaContext.Provider value={playing}>
      <PerformPlayerRow />
    </SessionMediaContext.Provider>,
  );
  const row = screen.getByRole('region', { name: 'Backing track' });
  expect(row).toHaveTextContent('Rehearsal 01');
  expect(row).toHaveTextContent('1:12');
  expect(row).toHaveTextContent('Output muted');
  expect(
    within(row)
      .getAllByRole('button')
      .map((b) => b.textContent),
  ).toEqual(['Rehearsal 01', 'Pause', 'Stop track', 'Next']);
});

it('Library lists tracks in Backing order; Play cues then plays; Protect locks edits', async () => {
  const value = media({
    player: snapshot('ready', 0, { order: ['t2', 't1'] }),
    tracks: [tracks[1]!, tracks[0]!],
  });
  vi.mocked(setPlayerOrder).mockResolvedValue(snapshot('ready'));
  const view = withMedia(value, <BackingTracks connected />);
  // The shared Library list keeps the Backing order.
  expect(
    screen
      .getAllByRole('button', { name: /^Play Rehearsal/ })
      .map((button) => button.getAttribute('aria-label')),
  ).toEqual(['Play Rehearsal 02', 'Play Rehearsal 01']);
  fireEvent.click(screen.getByRole('button', { name: 'Play Rehearsal 02' }));
  await waitFor(() =>
    expect(value.send).toHaveBeenNthCalledWith(1, { kind: 'cue', asset: 't2' }),
  );
  await waitFor(() =>
    expect(value.send).toHaveBeenNthCalledWith(2, { kind: 'play' }, 't2'),
  );
  // Everything else is in plain sight in the opened track's details.
  await userEvent.click(screen.getByRole('button', { name: /^Rehearsal 01/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Move up' }));
  await waitFor(() =>
    expect(setPlayerOrder).toHaveBeenCalledWith(['t1', 't2']),
  );
  vi.mocked(protectState).mockResolvedValue({ on: true });
  view.unmount();
  withMedia(value, <BackingTracks connected />);
  expect(
    await screen.findByText(/Protect is on\. Turn Protect off to import/),
  ).toBeVisible();
  expect(
    screen.getByRole('button', { name: /Import WAV or MP3…/ }),
  ).toBeDisabled();
  // Playing still works under Protect.
  expect(
    screen.getByRole('button', { name: 'Play Rehearsal 01' }),
  ).toBeEnabled();
});

it('does not play the track a second viewer cued while a library row was opening', async () => {
  vi.mocked(mediaLibrary).mockResolvedValue({
    assets: tracks,
    quarantined: [],
    usedBytes: 0,
  });
  const initial = snapshot('ready');
  const requested = snapshot('ready', 0, {
    revision: 4,
    track: { ...initial.track!, id: 't2', title: 'Rehearsal 02' },
  });
  vi.mocked(playerCommand)
    .mockImplementationOnce(async () => {
      publishPlayer({ ...initial, revision: 5 });
      return requested;
    })
    .mockRejectedValueOnce(
      new DeviceError(
        'The cued track changed; check the player and try again',
        'conflict',
        409,
      ),
    );
  render(
    <SessionMediaProvider>
      <BackingTracks connected />
    </SessionMediaProvider>,
  );
  act(() => publishPlayer(initial));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Play Rehearsal 02' }),
  );
  await waitFor(() => expect(playerCommand).toHaveBeenCalledTimes(2));
  expect(vi.mocked(playerCommand).mock.calls[1]![0]).toMatchObject({
    expectedCue: 't2',
    command: { kind: 'play' },
  });
  expect(await screen.findByText(/The cued track changed/)).toBeVisible();
});

it('provider: draws from the stream and sends one command path with IDs and the cue', async () => {
  vi.mocked(mediaLibrary).mockResolvedValue({
    assets: tracks,
    quarantined: [],
    usedBytes: 0,
  });
  vi.mocked(monitoring).mockResolvedValue({
    audio: { monitoring: { output_muted: false } },
  } as unknown as Monitoring);
  vi.mocked(playerCommand).mockRejectedValueOnce(
    new DeviceError('This is the last track', 'conflict', 409),
  );
  render(
    <SessionMediaProvider>
      <PerformPlayerRow />
      <MediaSheets />
    </SessionMediaProvider>,
  );
  act(() => publishPlayer(snapshot('ready', 0)));
  const row = await screen.findByRole('region', { name: 'Backing track' });
  fireEvent.click(within(row).getByRole('button', { name: 'Next' }));
  await waitFor(() => expect(playerCommand).toHaveBeenCalledTimes(1));
  const request = vi.mocked(playerCommand).mock.calls[0]![0];
  expect(request).toMatchObject({
    origin: 'ui',
    expectedCue: 't1',
    command: { kind: 'next' },
  });
  expect(request.requestId).toMatch(/[0-9a-f-]{36}/);
  expect(await within(row).findByRole('alert')).toHaveTextContent(
    'This is the last track.',
  );
  // A reply never replaces a newer snapshot from the stream.
  vi.mocked(playerCommand).mockResolvedValueOnce(
    snapshot('ready', 0, { revision: 2 }),
  );
  act(() => publishPlayer(snapshot('paused', 30, { revision: 5 })));
  fireEvent.click(await within(row).findByRole('button', { name: 'Play' }));
  await waitFor(() => expect(playerCommand).toHaveBeenCalledTimes(2));
  expect(vi.mocked(playerCommand).mock.calls[1]![0].expectedCue).toBeNull();
  expect(row).toHaveTextContent('Paused');
  await waitFor(() => expect(mediaLibrary).toHaveBeenCalled());
});

it('provider: a Stop pressed while another press is being sent still stops', async () => {
  vi.mocked(mediaLibrary).mockResolvedValue({
    assets: tracks,
    quarantined: [],
    usedBytes: 0,
  });
  vi.mocked(monitoring).mockResolvedValue({
    audio: { monitoring: { output_muted: false } },
  } as unknown as Monitoring);
  let answer!: (state: PlayerSnapshot) => void;
  vi.mocked(playerCommand)
    .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    .mockResolvedValueOnce(snapshot('ready', 0, { revision: 7 }));
  function Presses() {
    const { send } = useSessionMedia();
    return (
      <>
        <button onClick={() => void send({ kind: 'skip_by', seconds: 10 })}>
          Skip
        </button>
        <button onClick={() => void send({ kind: 'next' })}>Next</button>
        <button onClick={() => void send({ kind: 'stop' })}>Stop</button>
      </>
    );
  }
  render(
    <SessionMediaProvider>
      <Presses />
    </SessionMediaProvider>,
  );
  act(() => publishPlayer(snapshot('playing', 30, { revision: 5 })));
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  // It follows the press being sent, so the device cannot act on them in reverse.
  expect(playerCommand).toHaveBeenCalledTimes(1);
  await act(async () => answer(snapshot('playing', 40, { revision: 6 })));
  await waitFor(() => expect(playerCommand).toHaveBeenCalledTimes(2));
  expect(
    vi.mocked(playerCommand).mock.calls.map(([call]) => call.command.kind),
  ).toEqual(['skip_by', 'stop']);
});

it('provider: shares the monitor reader with other views and never writes while reading mute', async () => {
  vi.mocked(mediaLibrary).mockResolvedValue({
    assets: tracks,
    quarantined: [],
    usedBytes: 0,
  });
  vi.mocked(monitoring).mockResolvedValue({
    sequence: 100,
    audio: { monitoring: { output_muted: true } },
  } as unknown as Monitoring);
  function AnotherView() {
    useMonitorFeed(1000);
    return null;
  }
  render(
    <SessionMediaProvider>
      <AnotherView />
      <PerformPlayerRow />
    </SessionMediaProvider>,
  );
  act(() => publishPlayer(snapshot('ready', 0)));
  await screen.findByText('Output muted');
  expect(monitoring).toHaveBeenCalledTimes(1);
  expect(playerCommand).not.toHaveBeenCalled();
});
