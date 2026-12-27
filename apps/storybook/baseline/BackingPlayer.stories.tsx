// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, spyOn, userEvent, within } from 'storybook/test';

import { exampleWaveform } from '../../../packages/ui/src/widgets/practice.data';
import type { MediaAsset, PlayerSnapshot } from '../../web/src/api';
import { MediaSheets } from '../../web/src/components/media/PlayerSheet';
import {
  type MediaSheet,
  type SessionMedia,
  SessionMediaContext,
} from '../../web/src/components/media/sessionMedia';
import { blankRecipe } from '../../web/src/components/media/stemMix';
import { StemMixEditor } from '../../web/src/components/media/StemMixEditor';

const RATE = 48000;
const asset = (id: string, title: string, seconds: number): MediaAsset => ({
  id,
  title,
  kind: 'backing',
  schema: 1,
  created_at: '2026-01-01T00:00:00Z',
  playback: { trim_db: 0 },
  source: {
    bytes: 8_700_000,
    channels: 2,
    codec: 'mp3',
    container: 'mp3',
    file: 'original.mp3',
    frames: RATE * seconds,
    lossy: true,
    rate: RATE,
    sha256: 'x',
  },
  renders: [
    {
      channels: 2,
      file: 'play-48000.f32',
      frames: RATE * seconds,
      rate: RATE,
      sha256: 'y',
      loudness_lufs: -18,
      peak_dbfs: -1,
    },
  ],
});
const tracks = [
  asset('harbour', 'Harbour Lights', 212),
  asset('tide', 'Slow Tide', 248),
  asset('bus', 'Night Bus', 187),
];
/** Harbour Lights plays as stems; the others play as one file. */
const cued = (id: string): Partial<PlayerSnapshot> => {
  const track = tracks.find((row) => row.id === id)!;
  return {
    state: 'ready',
    frame: 0,
    // Slow Tide starts with a loop from 1:00 to 1:30.
    range: id === 'tide' ? { a: RATE * 60, b: RATE * 90 } : null,
    track: {
      id,
      title: track.title,
      frames: track.source!.frames,
      rate: RATE,
      channels: 2,
      trimDb: 0,
    },
    stems:
      id === 'harbour'
        ? {
            source: id,
            split: 'six',
            roles: ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'],
            recipe: blankRecipe('six'),
          }
        : null,
  };
};

/** The app's own player, with a stand-in device. No sound is played. */
function Example({
  start,
  song,
  stems = false,
}: {
  start: MediaSheet;
  song: string;
  /** Library → a song → Stems and mixes, in place of the player. */
  stems?: boolean;
}) {
  const [sheet, setSheet] = useState<MediaSheet>(start);
  const [player, setPlayer] = useState<PlayerSnapshot>({
    state: 'ready',
    frame: 0,
    repeat: false,
    levelDb: -6,
    order: tracks.map((track) => track.id),
    revision: 1,
    underruns: 0,
    ...cued(song),
  });
  const [receivedAt, setReceivedAt] = useState(() => performance.now());
  const send: SessionMedia['send'] = async (command) => {
    const next = ((): Partial<PlayerSnapshot> => {
      switch (command.kind) {
        case 'cue':
          return cued(command.asset);
        case 'play':
          return { state: 'playing' };
        case 'pause':
          return { state: 'paused' };
        case 'stop':
          return { state: 'ready', frame: 0 };
        case 'seek_to':
          return { frame: command.frame };
        case 'set_level':
          return { levelDb: command.db };
        case 'set_practice_range':
          return { range: command.range };
        case 'set_stem_mix':
          return {
            stems: player.stems && {
              ...player.stems,
              recipe: command.recipe,
            },
          };
        default:
          return {};
      }
    })();
    setPlayer((now) => ({ ...now, ...next }));
    setReceivedAt(performance.now());
    return true;
  };
  const value: SessionMedia = {
    ready: true,
    player,
    receivedAt,
    shown: player.state,
    muted: false,
    slow: false,
    pending: false,
    refusal: '',
    clearRefusal: () => {},
    notice: '',
    send,
    library: { assets: tracks, quarantined: [], usedBytes: 0 },
    libraryError: '',
    refreshLibrary: () => {},
    tracks,
    uploads: [],
    queue: null,
    sheet,
    setSheet,
  };
  return (
    <SessionMediaContext.Provider value={value}>
      {stems ? (
        <StemMixEditor source={tracks[0]!} locked={false} onClose={() => {}} />
      ) : (
        <MediaSheets />
      )}
    </SessionMediaContext.Provider>
  );
}

const meta = {
  title: 'Focus/Player/Song screen',
  component: Example,
  parameters: { layout: 'fullscreen' },
  args: { start: { kind: 'player' }, song: 'harbour' },
  beforeEach: () => {
    const fetch = window.fetch.bind(window);
    const mock = spyOn(window, 'fetch').mockImplementation(
      async (input, init) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input),
          location.href,
        );
        if (!url.pathname.startsWith('/api/')) return fetch(input, init);
        const track = tracks.find((row) => url.pathname.includes(row.id));
        if (track && track.id !== 'bus' && url.pathname.endsWith('/timing'))
          return Response.json({
            source: 'x',
            frames: track.source!.frames,
            rate: RATE,
            bpm: 96,
            beats: [0, 30000, 60000],
            peaks: exampleWaveform(240),
          });
        if (url.pathname.endsWith('/split-options'))
          return Response.json({ modes: ['four', 'six'] });
        if (track && url.pathname.includes('/songs/'))
          return Response.json(
            url.pathname.endsWith(track.id)
              ? {
                  source: track.id,
                  splits: [
                    {
                      id: 'six',
                      mode: 'six',
                      frames: track.source!.frames,
                      rate: RATE,
                      sourceSha256: 'x',
                      modelSha256: 'y',
                    },
                  ],
                  mixes: [],
                }
              : null,
          );
        return Response.json(null);
      },
    );
    return () => mock.mockRestore();
  },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A split song: one-tap mixes, and the faders when you want them. */
export const SplitSong: Story = {
  play: async () => {
    const view = within(document.body);
    await userEvent.click(
      await view.findByRole('button', { name: 'No guitar' }),
    );
    await expect(
      view.queryByRole('slider', { name: 'Drums level' }),
    ).toBeNull();
    await userEvent.click(view.getByRole('button', { name: 'Faders' }));
    await expect(
      view.getByRole('button', { name: 'Mute Guitar' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(
      view.getByRole('button', { name: 'Undo mix change' }),
    );
    await expect(
      view.getByRole('button', { name: 'Full song' }),
    ).toHaveAttribute('aria-pressed', 'true');
  },
};

/** A loop from 1:00 to 1:30: drag its edges on the waveform. */
export const Loop: Story = {
  args: { song: 'tide' },
  play: async () => {
    const view = within(document.body);
    const position = await view.findByRole('slider', { name: 'Position' });
    await expect(position).toBeVisible();
    await expect(
      await view.findByRole('slider', { name: 'Loop end' }),
    ).toHaveAttribute('aria-valuenow', '90');
  },
};

/** No waveform yet: a plain position bar, and one button to find the tempo. */
export const BeforeAnalysis: Story = { args: { song: 'bus' } };

/** Open a song, or play it from the list. */
export const List: Story = {
  args: { start: { kind: 'list' }, song: 'tide' },
  play: async () => {
    const view = within(document.body);
    await userEvent.click(
      await view.findByRole('button', { name: 'Cue Harbour Lights' }),
    );
    await expect(
      await view.findByRole('dialog', { name: 'Backing player' }),
    ).toHaveTextContent('Harbour Lights');
  },
};

/** All the stems of a song. Its nine starting mixes wrap and stay readable. */
export const StemsAndMixes: Story = {
  args: { stems: true },
  play: async () => {
    const view = within(document.body);
    const starts = within(
      await view.findByRole('radiogroup', { name: 'Start from' }),
    ).getAllByRole('radio');
    await expect(starts).toHaveLength(9);
    for (const choice of starts)
      await expect(choice.scrollWidth).toBeLessThanOrEqual(choice.clientWidth);
  },
};
