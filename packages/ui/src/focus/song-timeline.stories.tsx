// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowLeft } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import { type SongChange } from '../lib/song-changes';
import {
  type Peaks,
  SongTimeline,
  type TimelinePreset,
} from '../patterns/song-timeline';
import { exampleWaveform } from '../widgets/practice.data';

const duration = 318;
const shape = exampleWaveform();
/** A made-up song at 96 BPM: every beat starts hard and dies away. */
const loudness = (time: number) => {
  const beat = (time * 96) / 60;
  const pick = Math.exp(-(beat % 0.5) * 5);
  const grain = Math.abs(Math.sin(time * 1931) * Math.sin(time * 4177));
  const section = shape[Math.floor((time / duration) * shape.length)] ?? 0.3;
  return Math.min(1, section * (0.2 + 0.8 * pick) * (0.55 + 0.45 * grain));
};
const peaks: Peaks = (from, to, count) =>
  Array.from({ length: count }, (_, i) => {
    const step = (to - from) / count;
    return Math.max(
      ...Array.from({ length: 6 }, (_, n) =>
        loudness(from + (i + n / 6) * step),
      ),
    );
  });
const parts = ['Vocals', 'Drums', 'Bass', 'Guitar', 'Piano', 'Other'];
const scenes = (...names: string[]) =>
  names.map((name) => ({ id: name, name }));
const presets: TimelinePreset[] = [
  {
    id: 'glass',
    name: 'Glass Clean',
    scenes: scenes('Clean', 'Rhythm', 'Ambient'),
    loaded: true,
  },
  {
    id: 'crunch',
    name: 'Stereo Crunch',
    scenes: scenes('Crunch', 'Dirt', 'Lead'),
    loaded: true,
  },
  {
    id: 'tide',
    name: 'Tide Morph',
    scenes: scenes('Verse', 'Wall'),
    loaded: false,
  },
];
const change = (
  at: number,
  preset: string,
  scene: string,
  room: SongChange['room'],
  more: Partial<SongChange> = {},
): SongChange => ({
  id: String(at),
  at,
  preset,
  scene,
  room,
  rest: false,
  fade: 0,
  ...more,
});
const song = [
  change(0, 'glass', 'Rhythm', {}),
  change(180, 'glass', 'Clean', { Guitar: 'mute' }),
  change(240, 'crunch', 'Dirt', {}),
];

function Player({
  start = [],
  at = 0,
  split = true,
}: {
  start?: SongChange[];
  at?: number;
  split?: boolean;
}) {
  const [changes, setChanges] = useState(start);
  const [position, setPosition] = useState(at);
  const [playing, setPlaying] = useState(false);
  const [following, setFollowing] = useState(true);
  // Simulated playback; Storybook has no audio.
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(
      () => setPosition((p) => Math.min(duration, p + 0.05)),
      50,
    );
    return () => window.clearInterval(timer);
  }, [playing]);
  return (
    <main className="flex min-h-dvh flex-col gap-4 bg-background px-4 pt-3 text-foreground sm:px-8 sm:py-6">
      <header className="flex items-center gap-1">
        <Button variant="ghost" size="icon" aria-label="Back to backing tracks">
          <ArrowLeft aria-hidden />
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight">
          Harbour Lights
        </h1>
      </header>
      <SongTimeline
        duration={duration}
        position={position}
        peaks={peaks}
        changes={changes}
        onChanges={setChanges}
        presets={presets}
        parts={split ? parts : []}
        following={following}
        onFollowing={setFollowing}
        onSeek={setPosition}
        playing={playing}
        onPlaying={setPlaying}
        rig={{ preset: 'glass', scene: 'Clean' }}
      />
    </main>
  );
}

export default {
  title: 'Focus/Rehearsal/Song timeline',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

/** Rest, clean with the guitar muted, a lead over the quiet guitar, dirt. */
export const Editor: StoryObj = {
  render: () => (
    <Player
      start={[
        change(0, 'glass', 'Rhythm', {}, { rest: true }),
        change(60, 'glass', 'Rhythm', { Guitar: 'mute' }, { fade: 1 }),
        change(120, 'glass', 'Ambient', { Guitar: -12 }, { fade: 4 }),
        change(180, 'glass', 'Clean', { Guitar: 'mute' }, { fade: 1 }),
        change(240, 'crunch', 'Dirt', {}),
      ]}
      at={172}
    />
  ),
};

/** One clip for the whole song. Move to a spot and split it. */
export const Empty: StoryObj = { render: () => <Player at={42} /> };

/** Presets and scenes still follow a song without stems. */
export const NotSplit: StoryObj = {
  render: () => <Player start={song} at={172} split={false} />,
};

/** One preset is no longer loaded in the rig. */
export const PresetNotLoaded: StoryObj = {
  render: () => (
    <Player
      start={[...song, change(280, 'tide', 'Wall', { Guitar: 'mute' })]}
    />
  ),
};

export const FollowAndMissingPreset: StoryObj = {
  name: 'Follow off and an unavailable sound after Rest',
  render: () => (
    <Player
      start={[
        change(0, 'glass', 'Clean', {}),
        change(30, 'glass', 'Clean', {}, { rest: true }),
        change(60, 'tide', 'Wall', {}),
      ]}
      at={75}
    />
  ),
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const header = view.getByLabelText('Timeline at playhead');
    const follow = view.getByRole('switch', { name: 'Follow the timeline' });
    await expect(header).toHaveTextContent('Previous sound');
    await expect(header).toHaveTextContent('Tide Morph is not loaded');
    await userEvent.click(follow);
    await expect(header).toHaveTextContent('Follow off');
    await expect(header).not.toHaveTextContent('Tide Morph');
    await userEvent.click(follow);
    await expect(header).toHaveTextContent('Previous sound');
  },
};

const names = (view: ReturnType<typeof within>) =>
  within(view.getByRole('group', { name: 'Clips' }))
    .getAllByRole('button')
    .map((clip) => clip.textContent!.replace(/\s+/g, ' ').trim());

/** Taps only: split at 3:00, choose a scene, mute the guitar, fade, undo. */
export const TapTap: StoryObj = {
  render: () => (
    <div className="mx-auto max-w-sm">
      <Player at={180} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const tap = async (name: string | RegExp) =>
      userEvent.click(await view.findByRole('button', { name }));
    await tap('Split');
    await tap('Sound');
    await tap('Ambient');
    await tap('Track');
    const guitar = within(
      view.getByRole('radiogroup', { name: 'Guitar in the track' }),
    );
    await userEvent.click(guitar.getByRole('radio', { name: '−12 dB' }));
    await tap('Done');
    await expect(names(view)).toEqual([
      'Clean Glass Clean 0:00 to 3:00. The track plays every part',
      'Ambient Glass Clean 3:00 to 5:18. Guitar at −12 dB',
    ]);
    await tap('Trim');
    const from = view.getByRole('textbox', { name: 'From time' });
    await userEvent.type(from, '3:00.25{Enter}');
    await tap('From 10 ms later');
    await expect(names(view)[1]).toMatch('3:00.260 to 5:18');
    await tap('Done');
    await tap('Rest');
    await expect(names(view)[1]).toMatch(/^Rest .*Your guitar is silent/);
    await tap('Undo');
    await expect(names(view)[1]).toMatch('Guitar at −12 dB');
    await tap('Delete');
    await expect(names(view)).toHaveLength(1);
  },
};

/** With room: drag a part of the song, trim with the keyboard, shortcuts. */
export const BigScreen: StoryObj = {
  render: () => (
    // Keep the desktop drag handles available even in a narrow preview.
    <div
      className="relative max-w-full overflow-x-auto"
      data-slot="scroll-area"
    >
      <div className="w-[1100px]">
        <Player start={[change(0, 'glass', 'Rhythm', {})]} at={30} />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const wave = await view.findByRole('slider', { name: 'Song position' });
    const box = wave.getBoundingClientRect();
    const coords = (time: number) => ({
      clientX: box.left + (time / duration) * box.width,
      clientY: box.top + box.height / 2,
    });
    await userEvent.pointer([
      { keys: '[MouseLeft>]', target: wave, coords: coords(180) },
      { target: wave, coords: coords(240) },
      { keys: '[/MouseLeft]', target: wave, coords: coords(240) },
    ]);
    await userEvent.click(
      await view.findByRole('button', { name: 'Change 3:00 – 4:00' }),
    );
    await userEvent.click(view.getByRole('radio', { name: 'I rest' }));
    await expect(names(view)).toEqual([
      expect.stringMatching(/^Rhythm Glass Clean 0:00 to 3:00/),
      expect.stringMatching(/^Rest 3:00 to 4:00/),
      expect.stringMatching(/^Rhythm Glass Clean 4:00 to 5:18/),
    ]);
    view.getByRole('slider', { name: 'Clip end' }).focus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    await expect(names(view)[1]).toMatch(/^Rest 3:00 to 3:59\.980/);
    await userEvent.keyboard('{Delete}');
    await expect(names(view)).toHaveLength(2);
    await userEvent.keyboard('{Meta>}z{/Meta}');
    await expect(names(view)).toHaveLength(3);
  },
};
