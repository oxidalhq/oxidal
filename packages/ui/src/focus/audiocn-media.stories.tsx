// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowLeft,
  ArrowUUpLeft,
  ArrowUUpRight,
  Faders,
  Pause,
  Play,
  SpeakerHigh,
} from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from '../components/ui/dialog';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import { cn } from '../lib/cn';
import { formatTime } from '../lib/time';
import type { BackingStems } from '../patterns/backing-panel';
import { PracticePanel, type PracticeState } from '../widgets/practice';
import { exampleWaveform } from '../widgets/practice.data';
import { type StemControls, type StemRole } from '../widgets/stem-strip';
import { Transport } from '../widgets/transport';
import { MuteToggle, SoloToggle } from './audiocn/channel-toggle';
import {
  Fader,
  FaderRange,
  FaderThumb,
  FaderTrack,
  FaderValue,
} from './audiocn/fader';
import {
  TrackList,
  TrackListItem,
  TrackListItemActions,
  TrackListItemContent,
  TrackListItemDescription,
  TrackListItemDuration,
  TrackListItemTitle,
} from './audiocn/track-list';
import {
  Waveform,
  WaveformCanvas,
  WaveformCursor,
  WaveformHover,
  WaveformRegion,
} from './audiocn/waveform';
import { RigMetronome } from './rig-metronome.demo';

const peaks = exampleWaveform();
const from = (n: number) => [...peaks.slice(n), ...peaks.slice(0, n)];
const songs = [
  { id: 'harbour', title: 'Harbour Lights', duration: 212, bpm: 96, peaks },
  { id: 'tide', title: 'Slow Tide', duration: 248, bpm: 72, peaks: from(30) },
  { id: 'bus', title: 'Night Bus', duration: 187, bpm: 124, peaks: from(60) },
];
type Song = (typeof songs)[number];

const parts: Partial<Record<StemRole, string>> = {
  vocals: 'Vocals',
  drums: 'Drums',
  bass: 'Bass',
  guitar: 'Guitar',
  piano: 'Piano',
  other: 'Other',
};
const roles = Object.keys(parts) as StemRole[];
const fullMix = Object.fromEntries(
  roles.map((role) => [role, { level: 0, muted: false, solo: false }]),
) as BackingStems;
const without = (role: StemRole): BackingStems => ({
  ...fullMix,
  [role]: { level: 0, muted: true, solo: false },
});

type Mix = { name: string; stems: BackingStems };
const starts: Mix[] = [
  { name: 'Full song', stems: fullMix },
  { name: 'No guitar', stems: without('guitar') },
  { name: 'No bass', stems: without('bass') },
];

// Everything about one song, so leaving and coming back changes nothing.
type SongState = {
  /** Percent split, or null before splitting. */
  split: number | null;
  stems: BackingStems;
  past: BackingStems[];
  future: BackingStems[];
  saved: Mix | null;
  level: number;
  practice: PracticeState;
};
const fresh = (song: Song): SongState => ({
  split: null,
  stems: fullMix,
  past: [],
  future: [],
  saved: null,
  level: -6,
  practice: {
    position: 0,
    loop: null,
    looping: false,
    speed: 100,
    click: false,
    timing: 'beats',
    steady: song.bpm,
    level: -12,
  },
});
type Update = (change: (state: SongState) => Partial<SongState>) => void;

function sameMix(a: BackingStems, b: BackingStems) {
  return roles.every(
    (role) =>
      a[role]?.level === b[role]?.level &&
      a[role]?.muted === b[role]?.muted &&
      a[role]?.solo === b[role]?.solo,
  );
}
const mixesOf = (state: SongState) =>
  state.saved ? [...starts, state.saved] : starts;
const mixName = (state: SongState) =>
  mixesOf(state).find(({ stems }) => sameMix(state.stems, stems))?.name;

function StemFaders({
  stems,
  onChange,
  onCommit,
}: {
  stems: BackingStems;
  onChange: (role: StemRole, next: StemControls) => void;
  onCommit: () => void;
}) {
  return (
    <div
      role="group"
      aria-label="Stem levels"
      className="grid grid-cols-6 gap-1"
    >
      {roles.map((role) => {
        const name = parts[role]!;
        const stem = stems[role]!;
        return (
          <div key={role} className="grid min-w-0 justify-items-center gap-2">
            <Fader
              aria-label={name + ' level'}
              orientation="vertical"
              className="h-40 flex-col items-center"
              min={-24}
              max={6}
              step={0.5}
              resetValue={0}
              format={(db) => db.toFixed(1)}
              value={stem.level}
              onValueChange={(level) => onChange(role, { ...stem, level })}
              onValueCommitted={onCommit}
            >
              <FaderValue editable className="text-center" />
              <FaderTrack>
                <FaderRange />
                <FaderThumb />
              </FaderTrack>
            </Fader>
            <span
              className={cn(
                'truncate text-xs font-semibold',
                stem.muted && 'text-muted-foreground line-through',
              )}
            >
              {name}
            </span>
            <div className="grid justify-items-center gap-1 sm:flex">
              <MuteToggle
                className="size-11 data-pressed:bg-foreground data-pressed:text-background sm:size-9"
                aria-label={'Mute ' + name}
                pressed={stem.muted}
                onPressedChange={(muted) => onChange(role, { ...stem, muted })}
              >
                M
              </MuteToggle>
              <SoloToggle
                className="size-11 data-pressed:bg-brand data-pressed:text-primary-foreground sm:size-9"
                aria-label={'Solo ' + name}
                pressed={stem.solo}
                onPressedChange={(solo) => onChange(role, { ...stem, solo })}
              >
                S
              </SoloToggle>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Pick a mix in one tap; open the faders only to change one.
function Stems({ state, update }: { state: SongState; update: Update }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('My mix');
  // One drag or key press is one Undo step, however many values it passes.
  const gesture = useRef<BackingStems | null>(null);
  const current = mixName(state);

  const replace = (stems: BackingStems) =>
    update((s) => ({ stems, past: [...s.past, s.stems], future: [] }));

  function changeStem(role: StemRole, next: StemControls) {
    if (state.stems[role]?.level === next.level) {
      replace({ ...state.stems, [role]: next });
      return;
    }
    gesture.current ??= state.stems;
    update((s) => ({ stems: { ...s.stems, [role]: next } }));
  }
  function finishGesture() {
    const before = gesture.current;
    gesture.current = null;
    if (before)
      update((s) =>
        sameMix(before, s.stems)
          ? {}
          : { past: [...s.past, before], future: [] },
      );
  }

  if (state.split !== 100)
    return state.split === null ? (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Split the song to mute your part or mix the band.
        </p>
        <Button variant="outline" onClick={() => update(() => ({ split: 0 }))}>
          Split into stems
        </Button>
      </div>
    ) : (
      <div className="flex items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-3 text-sm font-medium">
          Splitting
          <progress
            value={state.split}
            max={100}
            className="h-2 min-w-0 flex-1 accent-brand"
          />
          <span className="w-10 font-mono text-xs tabular-nums">
            {state.split}%
          </span>
        </label>
        <Button variant="ghost" onClick={() => update(() => ({ split: null }))}>
          Cancel
        </Button>
      </div>
    );

  return (
    <section aria-label="Stems" className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          size="sm"
          aria-label="Mix"
          value={current ?? ''}
          onValueChange={(label) => {
            const mix = mixesOf(state).find((m) => m.name === label);
            if (mix) replace(mix.stems);
          }}
        >
          {mixesOf(state).map((mix) => (
            <Segment key={mix.name} value={mix.name}>
              {mix.name}
            </Segment>
          ))}
        </SegmentedControl>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Undo mix change"
            disabled={!state.past.length}
            onClick={() =>
              update((s) => ({
                stems: s.past.at(-1)!,
                past: s.past.slice(0, -1),
                future: [...s.future, s.stems],
              }))
            }
          >
            <ArrowUUpLeft aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Redo mix change"
            disabled={!state.future.length}
            onClick={() =>
              update((s) => ({
                stems: s.future.at(-1)!,
                future: s.future.slice(0, -1),
                past: [...s.past, s.stems],
              }))
            }
          >
            <ArrowUUpRight aria-hidden />
          </Button>
          <Button
            variant={open ? 'secondary' : 'ghost'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <Faders aria-hidden />
            Faders
          </Button>
        </div>
      </div>
      {open && (
        <div
          onPointerUp={finishGesture}
          onLostPointerCapture={finishGesture}
          onKeyUp={finishGesture}
          onPointerCancel={() => {
            const before = gesture.current;
            gesture.current = null;
            if (before) update(() => ({ stems: before }));
          }}
        >
          <StemFaders
            stems={state.stems}
            onChange={changeStem}
            onCommit={finishGesture}
          />
        </div>
      )}
      {!current && (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const saved = { name: name.trim(), stems: state.stems };
            update(() => ({ saved }));
          }}
        >
          <input
            aria-label="Mix name"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            className="min-h-touch min-w-0 flex-1 rounded-md border border-border bg-background px-3"
          />
          <Button
            type="submit"
            disabled={
              !name.trim() || starts.some((m) => m.name === name.trim())
            }
          >
            Save mix
          </Button>
        </form>
      )}
    </section>
  );
}

function SongPlayer({
  song,
  state,
  playing,
  setPlaying,
  update,
  back,
}: {
  song: Song;
  state: SongState;
  playing: boolean;
  setPlaying: (playing: boolean) => void;
  update: Update;
  back: () => void;
}) {
  const { practice } = state;
  const [metronome, setMetronome] = useState(false);
  const setPractice = (next: Partial<PracticeState>) =>
    update((s) => ({ practice: { ...s.practice, ...next } }));
  return (
    <section aria-label="Player" className="grid min-w-0 gap-4">
      <header className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Back to backing tracks"
          onClick={back}
        >
          <ArrowLeft aria-hidden />
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-2xl font-semibold tracking-tight">
          {song.title}
        </h1>
      </header>
      <div className="flex items-center gap-4">
        <Transport
          state={playing ? 'playing' : practice.position ? 'paused' : 'cued'}
          onPlay={() => {
            if (practice.position >= song.duration)
              setPractice({ position: 0 });
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onStop={() => {
            setPlaying(false);
            setPractice({ position: 0 });
          }}
        />
        <Fader
          aria-label="Backing level"
          className="min-w-0 flex-1 flex-row items-center sm:ml-auto sm:max-w-72"
          min={-24}
          max={6}
          step={0.5}
          resetValue={-6}
          value={state.level}
          onValueChange={(level) => update(() => ({ level }))}
        >
          <SpeakerHigh aria-hidden className="shrink-0" />
          <FaderTrack>
            <FaderRange />
            <FaderThumb />
          </FaderTrack>
          <FaderValue editable className="shrink-0" />
        </Fader>
      </div>
      <Stems state={state} update={update} />
      <PracticePanel
        renderWaveform={(view) => (
          <Waveform
            peaks={song.peaks}
            duration={song.duration}
            currentTime={view.position}
            onSeek={view.seek}
            interactive
            aria-label="Song position"
            className="h-20 [--waveform-progress:var(--color-brand)]"
          >
            <WaveformCanvas />
            <WaveformCursor />
            <WaveformHover />
            {view.loop && (
              <WaveformRegion
                start={view.loop.a}
                end={view.loop.b}
                resizable
                draggable
                onValueChange={({ start, end }) =>
                  view.setLoop({ a: start, b: end })
                }
                className={view.looping ? undefined : 'opacity-50'}
              />
            )}
          </Waveform>
        )}
        duration={song.duration}
        waveform={song.peaks}
        bpm={song.bpm}
        value={practice}
        onChange={setPractice}
        onTempo={(steady) => setPractice({ steady })}
        onMetronome={() => setMetronome(true)}
      />
      <Dialog open={metronome} onOpenChange={setMetronome}>
        <DialogContent>
          <DialogHeader title="Metronome" />
          <DialogBody>
            <RigMetronome
              click={{
                bpm: practice.timing === 'steady' ? practice.steady : song.bpm,
                level: practice.level,
              }}
              running={practice.click}
              onRunning={(click) => setPractice({ click })}
              onClick={({ bpm, level }) =>
                setPractice(
                  bpm === song.bpm && practice.timing === 'beats'
                    ? { level }
                    : { level, steady: bpm, timing: 'steady' },
                )
              }
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function BackingTracks() {
  const [states, setStates] = useState<Record<string, SongState>>(() =>
    Object.fromEntries(songs.map((song) => [song.id, fresh(song)])),
  );
  const [open, setOpen] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const change = (id: string, next: Parameters<Update>[0]) =>
    setStates((all) => ({ ...all, [id]: { ...all[id]!, ...next(all[id]!) } }));

  // Simulated playback and splitting; Storybook has no audio.
  useEffect(() => {
    if (!playing) return;
    const song = songs.find((s) => s.id === playing)!;
    const { position, speed, loop, looping } = states[playing]!.practice;
    const timer = window.setTimeout(() => {
      const ahead = position + speed / 100;
      const next =
        looping && loop && ahead >= loop.b
          ? loop.a
          : Math.min(song.duration, ahead);
      change(playing, (s) => ({ practice: { ...s.practice, position: next } }));
      if (next >= song.duration) setPlaying(null);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [playing, states]);
  const splitting = songs
    .filter(({ id }) => (states[id]!.split ?? 100) < 100)
    .map((s) => s.id)
    .join();
  useEffect(() => {
    if (!splitting) return;
    const timer = window.setInterval(() => {
      for (const id of splitting.split(','))
        change(id, ({ split }) => ({
          split: split === null ? null : Math.min(100, split + 10),
        }));
    }, 200);
    return () => window.clearInterval(timer);
  }, [splitting]);

  const song = songs.find((s) => s.id === open);
  return (
    <main className="min-h-dvh bg-background px-4 py-5 text-foreground sm:px-8 sm:py-10">
      <div className="mx-auto grid w-full max-w-2xl grid-cols-[minmax(0,1fr)] gap-4">
        {song ? (
          <SongPlayer
            key={song.id}
            song={song}
            state={states[song.id]!}
            playing={playing === song.id}
            setPlaying={(on) => setPlaying(on ? song.id : null)}
            update={(next) => change(song.id, next)}
            back={() => setOpen(null)}
          />
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">
              Backing tracks
            </h1>
            <TrackList aria-label="Backing tracks">
              {songs.map((s) => {
                const state = states[s.id]!;
                const on = playing === s.id;
                return (
                  <TrackListItem
                    key={s.id}
                    active={on}
                    playing={on}
                    tabIndex={-1}
                    className="min-h-14"
                  >
                    <TrackListItemContent>
                      <TrackListItemTitle>
                        <button
                          type="button"
                          className="text-left before:absolute before:inset-0 before:rounded-lg focus-visible:outline-none focus-visible:before:outline-2 focus-visible:before:outline-ring"
                          onClick={() => setOpen(s.id)}
                        >
                          {s.title}
                        </button>
                      </TrackListItemTitle>
                      <TrackListItemDescription>
                        {s.bpm} BPM
                        {state.split === 100
                          ? ' · ' + (mixName(state) ?? 'Unsaved mix')
                          : state.split !== null &&
                            ' · Splitting ' + state.split + '%'}
                      </TrackListItemDescription>
                    </TrackListItemContent>
                    <TrackListItemDuration>
                      {formatTime(s.duration)}
                    </TrackListItemDuration>
                    <TrackListItemActions className="relative">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={(on ? 'Pause ' : 'Play ') + s.title}
                        onClick={() => setPlaying(on ? null : s.id)}
                      >
                        {on ? <Pause aria-hidden /> : <Play aria-hidden />}
                      </Button>
                    </TrackListItemActions>
                  </TrackListItem>
                );
              })}
            </TrackList>
          </>
        )}
      </div>
    </main>
  );
}

export default {
  title: 'Focus/Rehearsal/Backing Tracks and Stems',
  parameters: { layout: 'fullscreen' },
  render: () => <BackingTracks />,
} satisfies Meta;

/** Open a song and play; stems, mixes and practice tools are on the same screen. */
export const HarbourLights: StoryObj = {};

/** Split, choose a mix, change it, undo, and find it unchanged from the list. */
export const SplitAndMix: StoryObj = {
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const press = async (name: string | RegExp) =>
      userEvent.click(await view.findByRole('button', { name }));
    await press('Harbour Lights');
    await press('Split into stems');
    const mix = (name: string) => view.findByRole('radio', { name });
    await waitFor(() => view.getByRole('button', { name: 'Faders' }), {
      timeout: 8000,
    });
    await userEvent.click(await mix('No guitar'));
    await press('Faders');
    await expect(
      view.getByRole('button', { name: 'Mute Guitar' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await press('Mute Drums');
    await expect(view.getByLabelText('Mix name')).toBeVisible();
    await press('Undo mix change');
    await expect(await mix('No guitar')).toBeChecked();
    await press('Back to backing tracks');
    await expect(view.getByText(/No guitar/)).toBeVisible();
    await press('Harbour Lights');
    await expect(await mix('No guitar')).toBeChecked();
  },
};
