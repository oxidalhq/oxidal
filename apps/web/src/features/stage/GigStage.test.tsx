// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import {
  recallOccurrence,
  type RigAudioState,
  type RigDocument,
  sceneNotes,
  unitLevels,
} from '../../api';
import { setLeaveGuard } from '../../lib/leaveGuard';
import { GigStage } from './GigStage';
import { setOutputMute } from './outputMute';

vi.mock('../../api', () => ({
  sceneNotes: vi.fn(async () => ({ revision: '', notes: {} })),
  setOrder: async () => ({
    revision: 'list2',
    entries: [
      {
        name: 'Atlas encore',
        entry: {
          id: 'again',
          preset: { kind: 'rig' },
          settings: { track: 'song', mix: 'quiet' },
        },
        content: 'atlas',
      },
      {
        name: 'Far song',
        entry: { id: 'far', preset: { kind: 'rig' }, settings: {} },
        content: 'outside',
      },
      {
        name: 'Old song',
        entry: { id: 'old', preset: { kind: 'tone3000' }, settings: {} },
        content: 'old',
      },
    ],
  }),
  songView: async () => ({ mixes: [{ id: 'quiet', asset: 'song-quiet' }] }),
  recallOccurrence: vi.fn(async () => {}),
  rigAudioState: vi.fn(async () => ({})),
  unitLevels: vi.fn(async (next?: object) => ({
    output_level_db: -6,
    mono: false,
    ...next,
  })),
}));
vi.unmock('../../MasterLevel');
vi.mock('../../components/media/VenueEq', () => ({
  VenueEq: () => <p>EQ editor</p>,
}));
const muted = vi.hoisted(() => ({ on: false }));
const live = vi.hoisted(() => ({
  entry: undefined as string | undefined,
  track: undefined as string | undefined,
  state: 'stopped',
  send: vi.fn(async () => true),
}));
vi.mock('../../components/media/sessionMedia', () => ({
  useSessionMedia: () => ({
    ready: true,
    pending: false,
    refusal: '',
    tracks: [{ id: 'song', title: 'Harbour Lights' }],
    player: {
      state: live.state,
      track: live.track ? { id: live.track } : null,
    },
    send: live.send,
  }),
}));
vi.mock('./outputMute', () => ({ setOutputMute: vi.fn(async () => {}) }));
vi.mock('../../monitorFeed', () => ({
  refreshMonitorFeed: vi.fn(),
  useMonitorReadings: vi.fn(),
  useMonitorFeed: () => ({
    snapshot: {
      set_entry: live.entry ? { entry: { id: live.entry } } : undefined,
      host: { temperature_c: 52 },
      audio: {
        monitoring: { output_muted: muted.on },
        deadline_misses: 2,
        xruns: 1,
        process_us_p95: 500,
        deadline_us: 1000,
      },
    },
    disconnected: false,
  }),
}));
vi.mock('../../useGuitars', () => ({
  useGuitars: () => ({
    profiles: { active: '1', guitars: [{ name: 'JIVA10', id: '1' }] },
  }),
}));
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  muted.on = false;
  live.entry = live.track = undefined;
  live.state = 'stopped';
  vi.clearAllMocks();
});
function gig() {
  const state = {
    configured: {
      revision: 'atlas',
      stream: { input: { period_frames: 64, periods: 4, sample_rate: 48000 } },
    },
    control: {
      scene: 'clean',
      scenes: {
        scenes: [
          { id: 'clean', name: 'Studio Clean' },
          { id: 'funk', name: 'Funk' },
        ],
      },
      midi: { connected: true },
    },
  } as unknown as RigAudioState;
  const document = {
    manifest: {
      extensions: { 'urn:oxidal:authoring': { factory_recipe: 'EXT-01' } },
    },
  } as unknown as RigDocument;
  return {
    state,
    document,
    connected: true,
    error: '',
    disabled: false,
    controllers: [],
    entries: [
      { id: 'one', revision: 'beef', pinned: false },
      { id: 'two', revision: 'missing', pinned: false },
    ],
    rows: [
      { id: 'one', name: 'Beef', state: 'ready' as const },
      { id: 'two', name: 'Cold', state: 'waiting' as const },
    ],
    choices: [
      { id: 'atlas', name: 'Atlas' },
      { id: 'beef', name: 'Beef' },
    ],
    select: vi.fn(),
    onRefresh: vi.fn(),
    onScene: vi.fn(),
    onRig: vi.fn(),
    onTools: vi.fn(),
  };
}
it('uses confirmed scenes, active guitar, ready bank and live readings', async () => {
  const props = gig();
  render(<GigStage {...props} />);
  expect(screen.getByText('1/2 loaded')).toBeVisible();
  expect(screen.getByText('Play clean chords under the band')).toBeVisible();
  expect(screen.getByText('JIVA10')).toBeVisible();
  fireEvent.click(screen.getByText('Full'));
  expect(screen.getByText('DSP 50%')).toBeVisible();
  expect(screen.getByText('64 × 4')).toBeVisible();
  fireEvent.click(screen.getByText('Funk'));
  expect(props.onScene).toHaveBeenCalledWith('funk');
  expect(screen.getByRole('heading', { name: 'Studio Clean' })).toBeVisible();
  fireEvent.click(screen.getByText('Gapless Bank'));
  fireEvent.click(screen.getByRole('button', { name: /1B\s*Cold/ }));
  expect(props.select).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('not loaded');
  fireEvent.click(screen.getByText('Gapless Bank'));
  fireEvent.click(screen.getByRole('button', { name: /1A\s*Beef/ }));
  expect(props.select).toHaveBeenCalledWith('beef');
  fireEvent.click(screen.getByText('Rig'));
  expect(props.onRig).toHaveBeenCalledOnce();
});
it('takes another scene while one is still fading in, but no other preset', () => {
  const props = gig();
  const state = {
    ...props.state,
    control: { ...props.state.control!, scene_transitioning: true },
  };
  render(<GigStage {...props} state={state} />);
  fireEvent.click(screen.getByText('Funk'));
  expect(props.onScene).toHaveBeenCalledWith('funk');
  fireEvent.click(screen.getByText('Gapless Bank'));
  fireEvent.click(screen.getByRole('button', { name: /1A\s*Beef/ }));
  expect(props.select).not.toHaveBeenCalled();
});
it('uses occurrence IDs, and blocks commands with stale readings', async () => {
  const props = gig();
  const { rerender } = render(<GigStage {...props} />);
  fireEvent.click(screen.getByText('Set list'));
  fireEvent.click(await screen.findByText('Atlas encore'));
  expect(recallOccurrence).toHaveBeenCalledWith('again', 'list2');
  await vi.waitFor(() => expect(props.onRefresh).toHaveBeenCalled());
  rerender(<GigStage {...props} connected={false} />);
  expect(screen.getByRole('status')).toHaveTextContent('Connection lost');
  fireEvent.click(screen.getByText('Funk'));
  expect(props.onScene).not.toHaveBeenCalled();
});

it('loads a set list song that is not in memory, and says the sound stops', async () => {
  let done = () => {};
  vi.mocked(recallOccurrence).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        done = () => resolve(undefined as never);
      }),
  );
  const props = gig();
  render(<GigStage {...props} />);
  fireEvent.click(screen.getByText('Set list'));
  const song = await screen.findByRole('button', { name: /Far song/ });
  expect(song).toHaveTextContent('Sound stops while it loads');
  fireEvent.click(song);
  expect(recallOccurrence).toHaveBeenCalledWith('far', 'list2');
  expect(screen.getByRole('status')).toHaveTextContent('Loading Far song…');
  done();
  await vi.waitFor(() => expect(props.onRefresh).toHaveBeenCalled());
  await vi.waitFor(() => expect(screen.queryByRole('status')).toBeNull());
});

it('says why a set list song did not load', async () => {
  vi.mocked(recallOccurrence).mockRejectedValueOnce(
    new Error('Save or discard your changes first'),
  );
  render(<GigStage {...gig()} />);
  fireEvent.click(screen.getByText('Set list'));
  fireEvent.click(await screen.findByRole('button', { name: /Far song/ }));
  await vi.waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(/changes/),
  );
});

it('sends a song that is not a rig to Library', async () => {
  render(<GigStage {...gig()} />);
  fireEvent.click(screen.getByText('Set list'));
  fireEvent.click(await screen.findByRole('button', { name: /Old song/ }));
  expect(recallOccurrence).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Old song plays from Library only',
  );
});

it('uses a personal note only on its own preset and scene', async () => {
  const props = gig();
  vi.mocked(sceneNotes).mockResolvedValueOnce({
    revision: '1',
    notes: { clean: 'Count four' },
  });
  const { rerender } = render(<GigStage {...props} />);
  await screen.findByText('Count four');
  const state = {
    ...props.state,
    control: { ...props.state.control!, scene: 'funk' },
  };
  rerender(<GigStage {...props} state={state} />);
  expect(screen.getByText('Mute quickly for a dry attack')).toBeTruthy();
  rerender(
    <GigStage
      {...props}
      state={{
        ...props.state,
        configured: { ...props.state.configured!, revision: 'other' },
      }}
    />,
  );
  expect(screen.queryByText('Count four')).toBeNull();
});

it('shows a muted output across the screen and unmutes it there', async () => {
  muted.on = true;
  render(<GigStage {...gig()} />);
  expect(screen.getByText('Output muted')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
  expect(setOutputMute).toHaveBeenCalledWith(false);
});
it('says why when unmuting fails', async () => {
  muted.on = true;
  vi.mocked(setOutputMute).mockRejectedValueOnce(
    new Error('Nothing is playing, so there is nothing to mute.'),
  );
  render(<GigStage {...gig()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
  expect(await screen.findByText(/Nothing is playing/)).toBeTruthy();
});
it('changes the master level and mutes from Sound', async () => {
  render(<GigStage {...gig()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sound' }));
  await screen.findByText('−6.0 dB');
  fireEvent.click(screen.getByRole('button', { name: 'Turn down 1 dB' }));
  expect(await screen.findByText('−7.0 dB')).toBeTruthy();
  expect(vi.mocked(unitLevels).mock.lastCall?.[0]).toMatchObject({
    output_level_db: -7,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
  expect(setOutputMute).toHaveBeenCalledWith(true);
});
it('opens Venue EQ over Gig Mode and asks before dropping an unsaved edit', () => {
  const asked = vi.fn();
  const forget = setLeaveGuard((go) => {
    asked(go);
    return true;
  });
  render(<GigStage {...gig()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sound' }));
  fireEvent.click(screen.getByRole('button', { name: 'Venue EQ' }));
  expect(screen.getByText('EQ editor')).toBeTruthy();
  const close = screen.getByRole('button', { name: 'Close Venue EQ' });
  fireEvent.click(close);
  expect(asked).toHaveBeenCalledOnce();
  expect(screen.getByText('EQ editor')).toBeTruthy();
  forget();
  fireEvent.click(close);
  expect(screen.queryByText('EQ editor')).toBeNull();
});
it('never holds the player in Venue EQ while the connection is lost', () => {
  const forget = setLeaveGuard(() => true);
  const { rerender } = render(<GigStage {...gig()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sound' }));
  fireEvent.click(screen.getByRole('button', { name: 'Venue EQ' }));
  rerender(<GigStage {...gig()} connected={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Close Venue EQ' }));
  expect(screen.queryByText('EQ editor')).toBeNull();
  forget();
});
it("cues, plays and stops the set list song's own mix", async () => {
  live.entry = 'again';
  const view = render(<GigStage {...gig()} />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Cue Harbour Lights' }),
  );
  await vi.waitFor(() =>
    expect(live.send).toHaveBeenCalledWith({
      kind: 'cue',
      asset: 'song-quiet',
    }),
  );
  live.track = 'song-quiet';
  view.rerender(<GigStage {...gig()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Play Harbour Lights' }));
  expect(live.send).toHaveBeenLastCalledWith({ kind: 'play' });
  live.state = 'playing';
  view.rerender(<GigStage {...gig()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Stop Harbour Lights' }));
  expect(live.send).toHaveBeenLastCalledWith({ kind: 'stop' });
});

it('shows no track row away from the set list', () => {
  render(<GigStage {...gig()} />);
  expect(screen.queryByRole('group', { name: 'Backing track' })).toBeNull();
});
