// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretDown, Metronome, Pause, Play } from '@phosphor-icons/react';
import { useRef } from 'react';

import { Button } from '../components/ui/button';
import { NumberField } from '../components/ui/number-field';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Slider } from '../components/ui/slider';
import { Switch } from '../components/ui/switch';
import { Caption, Readout } from '../components/ui/text';
import { cn } from '../lib/cn';
import { tempoFromTaps } from '../lib/tempo';
import {
  type Accent,
  ACCENT_NAME,
  ACCENT_ORDER,
  type ClickSide,
  type ClickSound,
  defaultAccents,
  groupAccents,
  grouping,
  GROUPINGS,
  METERS,
  type MetronomeSettings,
  type Subdivision,
} from './metronome-model';

/**
 * The metronome the device plays. These parts draw the Sprint 24 samples for
 * approval: the Rig button, the panel, practice tools, the Perform beat and
 * the tempo fields on a set-list entry. The device owns the beat; screens
 * show the bar and beat it reports.
 */
/** One dot per beat; a strong beat is larger, a silent one hollow. */
export function BeatDots({
  accents,
  beat,
  running,
  size = 'sm',
  onCycle,
}: {
  accents: Accent[];
  /** Zero-based beat the device is on. */
  beat: number;
  running: boolean;
  size?: 'sm' | 'lg';
  onCycle?: (index: number) => void;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center',
        size === 'lg' ? 'gap-2' : 'gap-1',
        onCycle && 'flex-wrap',
      )}
      role={onCycle ? 'group' : undefined}
      aria-label={onCycle ? 'Accents' : undefined}
      aria-hidden={onCycle ? undefined : true}
    >
      {accents.map((accent, i) => {
        const dot = (
          <span
            className={cn(
              'block rounded-full border border-current transition-colors duration-75',
              size === 'lg'
                ? accent === 'strong'
                  ? 'size-6'
                  : 'size-4'
                : accent === 'strong'
                  ? 'size-2.5'
                  : 'size-1.5',
              accent === 'soft' && 'opacity-50',
              accent === 'silent' && 'border-dashed opacity-40',
              running && i === beat && accent !== 'silent'
                ? 'border-brand bg-brand'
                : 'bg-transparent',
            )}
          />
        );
        return onCycle ? (
          <button
            key={i}
            type="button"
            className="grid min-h-touch min-w-touch place-items-center rounded-md focus-visible:outline-2 focus-visible:outline-ring"
            aria-label={`Beat ${i + 1}, ${ACCENT_NAME[accent]}`}
            onClick={() => onCycle(i)}
          >
            {dot}
          </button>
        ) : (
          <span key={i}>{dot}</span>
        );
      })}
    </span>
  );
}

/** The Rig toolbar button: press to start or stop; the caret opens the panel. */
export function MetronomeButton({
  running,
  bpm,
  beat,
  accents,
  onToggle,
  onOpen,
}: {
  running: boolean;
  bpm: number;
  beat: number;
  accents: Accent[];
  onToggle: () => void;
  onOpen: () => void;
}) {
  return (
    <span className="inline-flex items-center">
      <Button
        variant="ghost"
        className="gap-2 px-2"
        aria-pressed={running}
        aria-label={`Metronome ${running ? 'on' : 'off'}, ${Math.round(bpm)} BPM`}
        onClick={onToggle}
      >
        <Metronome className={running ? 'text-brand' : undefined} />
        <span className="font-mono tabular-nums">{Math.round(bpm)}</span>
        {running && (
          <BeatDots accents={accents} beat={beat} running={running} />
        )}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Metronome settings"
        onClick={onOpen}
      >
        <CaretDown />
      </Button>
    </span>
  );
}

function TapButton({ onBpm }: { onBpm: (bpm: number) => void }) {
  const taps = useRef<number[]>([]);
  return (
    <Button
      variant="outline"
      onClick={() => {
        const now = performance.now();
        const last = taps.current[taps.current.length - 1];
        taps.current =
          last && now - last > 2000 ? [now] : [...taps.current.slice(-7), now];
        const next = tempoFromTaps(taps.current);
        if (next && next >= 30 && next <= 300) onBpm(Math.round(next));
      }}
    >
      Tap
    </Button>
  );
}
const clampBpm = (bpm: number) =>
  Math.min(240, Math.max(40, Math.round(bpm * 10) / 10));

/** Tempo row shared by the panel and Perform. */
export function TempoRow({
  bpm,
  onBpm,
}: {
  bpm: number;
  onBpm: (bpm: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="icon"
        aria-label="Slower by 1 BPM"
        onClick={() => onBpm(clampBpm(bpm - 1))}
      >
        −
      </Button>
      <NumberField
        label="Tempo"
        value={bpm}
        min={40}
        max={240}
        step={1}
        fine={0.1}
        digits={1}
        unit="BPM"
        size="lg"
        onChange={(v) => onBpm(clampBpm(v))}
      />
      <Button
        variant="outline"
        size="icon"
        aria-label="Faster by 1 BPM"
        onClick={() => onBpm(clampBpm(bpm + 1))}
      >
        +
      </Button>
      <TapButton onBpm={onBpm} />
      <span className="flex">
        <Button variant="ghost" onClick={() => onBpm(clampBpm(bpm / 2))}>
          ½×
        </Button>
        <Button variant="ghost" onClick={() => onBpm(clampBpm(bpm * 2))}>
          2×
        </Button>
      </span>
    </div>
  );
}

const SOUNDS: [ClickSound, string][] = [
  ['beep', 'Beep'],
  ['wood', 'Wood'],
  ['hihat', 'Hi-hat'],
  ['rim', 'Rim'],
];
const SUBDIVISIONS: [Subdivision, string][] = [
  ['none', 'Beats only'],
  ['eighths', 'Eighths'],
  ['triplets', 'Triplets'],
  ['sixteenths', 'Sixteenths'],
];

/** The Metronome panel the Rig button opens. */
export function MetronomePanel({
  settings,
  onChange,
  running,
  onToggle,
  beat,
  monoOutput,
  source,
  songClick = false,
}: {
  settings: MetronomeSettings;
  onChange: (next: MetronomeSettings) => void;
  running: boolean;
  onToggle: () => void;
  beat: number;
  /** The rig's output is folded to mono; the click still keeps its side. */
  monoOutput: boolean;
  /** Where the tempo comes from, as the Tempo panel shows it today. */
  source: string;
  /** A backing track's own click is on, and uses the same level. */
  songClick?: boolean;
}) {
  const s = settings;
  const set = (patch: Partial<MetronomeSettings>) =>
    onChange({ ...s, ...patch });
  const meter = `${s.beats}/${s.unit}`;
  const groups = GROUPINGS[s.beats];
  return (
    <div className="grid gap-5" data-slot="metronome-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant={running ? 'default' : 'outline'}
          aria-pressed={running}
          onClick={onToggle}
        >
          {running ? <Pause weight="fill" /> : <Play weight="fill" />}
          {running ? 'Stop click' : 'Start click'}
        </Button>
      </div>
      <div className="grid gap-2">
        <TempoRow bpm={s.bpm} onBpm={(bpm) => set({ bpm })} />
        <Caption>
          {source} tempo. Echo, Motion and Moment in sync follow it too.
        </Caption>
      </div>

      <div className="grid gap-2">
        <Caption as="span">Time signature</Caption>
        <SegmentedControl
          aria-label="Time signature"
          size="sm"
          className="flex-wrap"
          value={meter}
          onValueChange={(value) => {
            const [beats, unit] = value.split('/').map(Number) as [
              number,
              4 | 8,
            ];
            set({ beats, unit, accents: defaultAccents(beats, unit) });
          }}
        >
          {METERS.map(([b, u]) => (
            <Segment key={`${b}/${u}`} value={`${b}/${u}`}>
              {b}/{u}
            </Segment>
          ))}
        </SegmentedControl>
        {groups && (
          <SegmentedControl
            aria-label="Grouping"
            size="xs"
            value={grouping(s.accents)}
            onValueChange={(value) =>
              set({ accents: groupAccents(value.split('+').map(Number)) })
            }
          >
            {groups.map((g) => (
              <Segment key={g.join('+')} value={g.join('+')}>
                {g.join('+')}
              </Segment>
            ))}
          </SegmentedControl>
        )}
        <BeatDots
          accents={s.accents}
          beat={beat}
          running={running}
          size="lg"
          onCycle={(i) =>
            set({
              accents: s.accents.map((a, j) =>
                j === i ? ACCENT_ORDER[(ACCENT_ORDER.indexOf(a) + 1) % 4]! : a,
              ),
            })
          }
        />
        <Caption>
          Press a beat to change it: Strong, Normal, Soft, Silent.
        </Caption>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1">
          <Caption as="span">Subdivision</Caption>
          <Select
            value={s.subdivision}
            onValueChange={(v) => set({ subdivision: v as Subdivision })}
          >
            <SelectTrigger aria-label="Subdivision">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUBDIVISIONS.map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="grid gap-1">
          <Caption as="span">Sound</Caption>
          <Select
            value={s.sound}
            onValueChange={(v) => set({ sound: v as ClickSound })}
          >
            <SelectTrigger aria-label="Sound">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SOUNDS.map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>
      {(s.subdivision === 'eighths' || s.subdivision === 'sixteenths') && (
        <Slider
          label="Swing"
          readout={s.swing + ' %'}
          value={[s.swing]}
          min={50}
          max={75}
          onValueChange={([v]) => set({ swing: v ?? s.swing })}
        />
      )}
      <Slider
        label="Click level"
        readout={s.level + ' dB'}
        value={[s.level]}
        min={-60}
        max={0}
        disabled={s.visualOnly && !songClick}
        onValueChange={([v]) => set({ level: v ?? s.level })}
      />

      <div className="grid gap-2">
        <Caption as="span">Click goes to</Caption>
        <SegmentedControl
          aria-label="Click goes to"
          size="sm"
          value={s.side}
          onValueChange={(v) => set({ side: v as ClickSide })}
        >
          <Segment value="both">Both sides</Segment>
          <Segment value="left">Left only</Segment>
          <Segment value="right">Right only</Segment>
        </SegmentedControl>
        <Caption>
          {monoOutput
            ? 'Your guitar plays mono on both sides. The click joins after that, so one side keeps it in your ear only.'
            : 'One side keeps the click in your ear and out of the other output.'}
        </Caption>
      </div>
      <label className="flex items-center justify-between gap-3">
        <span>
          Visual only
          <Caption as="span" className="block">
            The beat shows on every screen with no sound.
          </Caption>
        </span>
        <Switch
          aria-label="Visual only"
          checked={s.visualOnly}
          onCheckedChange={(visualOnly) => set({ visualOnly })}
        />
      </label>
      <div className="grid gap-2">
        <Caption as="span">Count-in before a backing track</Caption>
        <SegmentedControl
          aria-label="Count-in"
          size="sm"
          value={String(s.countIn)}
          onValueChange={(v) => set({ countIn: Number(v) as 0 | 1 | 2 })}
        >
          <Segment value="0">Off</Segment>
          <Segment value="1">1 bar</Segment>
          <Segment value="2">2 bars</Segment>
        </SegmentedControl>
      </div>
    </div>
  );
}

export type Trainer = {
  on: boolean;
  startPercent: number;
  step: number;
  everyBars: number;
};
export type Gap = { on: boolean; play: number; silent: number };

/** Speed trainer, gap click and timing check. */
export function MetronomePractice({
  target,
  current,
  trainer,
  onTrainer,
  gap,
  onGap,
  timing,
}: {
  target: number;
  /** The tempo the trainer is playing now. */
  current: number;
  trainer: Trainer;
  onTrainer: (t: Trainer) => void;
  gap: Gap;
  onGap: (g: Gap) => void;
  /** Mean offset in ms (negative is early), spread in ms, notes counted.
   * Leave undefined to hide the timing check; null shows its empty state. */
  timing?: { mean: number; spread: number; notes: number } | null;
}) {
  const start = Math.round((target * trainer.startPercent) / 100);
  return (
    <div className="grid gap-6" data-slot="metronome-practice">
      <section className="grid gap-3" aria-label="Speed trainer">
        <label className="flex items-center justify-between gap-3">
          <strong>Speed trainer</strong>
          <Switch
            aria-label="Speed trainer"
            checked={trainer.on}
            onCheckedChange={(on) => onTrainer({ ...trainer, on })}
          />
        </label>
        <Caption>
          Starts at {start} BPM and adds {trainer.step} BPM every{' '}
          {trainer.everyBars} bars until {Math.round(target)} BPM.
        </Caption>
        <Slider
          label="Start at"
          readout={trainer.startPercent + ' %'}
          value={[trainer.startPercent]}
          min={50}
          max={95}
          step={5}
          onValueChange={([v]) =>
            onTrainer({ ...trainer, startPercent: v ?? trainer.startPercent })
          }
        />
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1">
            <Caption as="span" aria-hidden>
              Add
            </Caption>
            <NumberField
              label="Add"
              value={trainer.step}
              min={1}
              max={10}
              digits={0}
              unit="BPM"
              onChange={(step) => onTrainer({ ...trainer, step })}
            />
          </div>
          <div className="grid gap-1">
            <Caption as="span" aria-hidden>
              Every
            </Caption>
            <NumberField
              label="Every"
              value={trainer.everyBars}
              min={1}
              max={16}
              digits={0}
              unit="bars"
              onChange={(everyBars) => onTrainer({ ...trainer, everyBars })}
            />
          </div>
        </div>
        {trainer.on && (
          <p aria-live="polite">
            Now <Readout>{current}</Readout> of {Math.round(target)} BPM
          </p>
        )}
      </section>

      <section className="grid gap-3" aria-label="Gap click">
        <label className="flex items-center justify-between gap-3">
          <strong>Gap click</strong>
          <Switch
            aria-label="Gap click"
            checked={gap.on}
            onCheckedChange={(on) => onGap({ ...gap, on })}
          />
        </label>
        <Caption>
          Plays {gap.play} {gap.play === 1 ? 'bar' : 'bars'}, then silent for{' '}
          {gap.silent} {gap.silent === 1 ? 'bar' : 'bars'}. Keep time through
          the gap.
        </Caption>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1">
            <Caption as="span" aria-hidden>
              Play
            </Caption>
            <NumberField
              label="Play"
              value={gap.play}
              min={1}
              max={8}
              digits={0}
              unit="bars"
              onChange={(play) => onGap({ ...gap, play })}
            />
          </div>
          <div className="grid gap-1">
            <Caption as="span" aria-hidden>
              Silent
            </Caption>
            <NumberField
              label="Silent"
              value={gap.silent}
              min={1}
              max={8}
              digits={0}
              unit="bars"
              onChange={(silent) => onGap({ ...gap, silent })}
            />
          </div>
        </div>
      </section>

      {timing !== undefined && (
        <section className="grid gap-3" aria-label="Timing check">
          <strong>Timing check</strong>
          <Caption>
            Compares each note on your dry guitar with the click.
          </Caption>
          {timing ? (
            <>
              <p aria-live="polite">
                <Readout size="lg">
                  {Math.abs(timing.mean)} ms{' '}
                  {timing.mean === 0 ? '' : timing.mean < 0 ? 'early' : 'late'}
                </Readout>
                <Caption as="span" className="block">
                  Average over the last {timing.notes} notes · spread ±
                  {timing.spread} ms
                </Caption>
              </p>
              <div
                className="relative h-6 rounded-md border border-border"
                role="img"
                aria-label={`Timing ${timing.mean} ms, spread ${timing.spread} ms`}
              >
                <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
                <span
                  className="absolute inset-y-1 rounded-sm bg-muted"
                  style={{
                    left: `calc(50% + ${((timing.mean - timing.spread) / 60) * 50}%)`,
                    width: `${((timing.spread * 2) / 60) * 50}%`,
                  }}
                />
                <span
                  className="absolute inset-y-0 w-0.5 bg-foreground"
                  style={{ left: `calc(50% + ${(timing.mean / 60) * 50}%)` }}
                />
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>60 ms early</span>
                <span>On the click</span>
                <span>60 ms late</span>
              </div>
            </>
          ) : (
            <Caption>Start the click and play a few notes.</Caption>
          )}
        </section>
      )}
    </div>
  );
}

/** Perform: bar and beat, large enough to read from a music stand. */
export function BeatDisplay({
  running,
  bar,
  beat,
  accents,
  settings,
  countingIn,
  onToggle,
  onBpm,
}: {
  running: boolean;
  bar: number;
  beat: number;
  accents: Accent[];
  settings: MetronomeSettings;
  countingIn: boolean;
  onToggle: () => void;
  onBpm: (bpm: number) => void;
}) {
  return (
    <section
      aria-label="Metronome"
      className="grid gap-3 rounded-lg border border-border p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0" aria-live="off">
          <span className="sr-only">
            {running ? `Bar ${bar}, beat ${beat + 1}` : 'Stopped'}
          </span>
          <span aria-hidden className="flex items-baseline gap-3">
            <Readout size="display">
              {running ? `${bar}.${beat + 1}` : '—'}
            </Readout>
            <span className="text-muted-foreground">
              {countingIn ? 'Count-in' : `${settings.beats}/${settings.unit}`}
              {settings.visualOnly ? ' · Visual only' : ''}
            </span>
          </span>
        </p>
        <BeatDots accents={accents} beat={beat} running={running} size="lg" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={running ? 'default' : 'outline'}
          size="lg"
          aria-pressed={running}
          onClick={onToggle}
        >
          {running ? <Pause weight="fill" /> : <Play weight="fill" />}
          {running ? 'Stop click' : 'Start click'}
        </Button>
        <TempoRow bpm={settings.bpm} onBpm={onBpm} />
      </div>
    </section>
  );
}

/** Tempo, time signature and count-in stored on one set-list entry. */
export function EntryTempo({
  bpm,
  meter,
  countIn,
  found,
  onChange,
}: {
  bpm: number | null;
  meter: string;
  countIn: 0 | 1 | 2;
  /** The tempo heard in the song's backing track, offered to use. */
  found?: number | null;
  onChange: (next: {
    bpm: number | null;
    meter: string;
    countIn: 0 | 1 | 2;
  }) => void;
}) {
  return (
    <div className="grid gap-3" data-slot="entry-tempo">
      <label className="flex items-center justify-between gap-3">
        <span>
          Use a tempo for this song
          <Caption as="span" className="block">
            Choosing the song sets the click and synced effects. A tap
            afterwards wins until the next song.
          </Caption>
        </span>
        <Switch
          aria-label="Use a tempo for this song"
          checked={bpm != null}
          onCheckedChange={(on) =>
            onChange({ bpm: on ? (found ?? 120) : null, meter, countIn })
          }
        />
      </label>
      {bpm != null && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1">
            <Caption as="span" aria-hidden>
              Song tempo
            </Caption>
            <NumberField
              label="Song tempo"
              value={bpm}
              min={40}
              max={240}
              fine={0.1}
              digits={1}
              unit="BPM"
              onChange={(v) => onChange({ bpm: clampBpm(v), meter, countIn })}
            />
          </div>
          <label className="grid gap-1">
            <Caption as="span">Time signature</Caption>
            <Select
              value={meter}
              onValueChange={(m) => onChange({ bpm, meter: m, countIn })}
            >
              <SelectTrigger aria-label="Song time signature">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {METERS.map(([b, u]) => (
                  <SelectItem key={`${b}/${u}`} value={`${b}/${u}`}>
                    {b}/{u}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1">
            <Caption as="span">Count-in</Caption>
            <Select
              value={String(countIn)}
              onValueChange={(v) =>
                onChange({ bpm, meter, countIn: Number(v) as 0 | 1 | 2 })
              }
            >
              <SelectTrigger aria-label="Song count-in">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">Off</SelectItem>
                <SelectItem value="1">1 bar</SelectItem>
                <SelectItem value="2">2 bars</SelectItem>
              </SelectContent>
            </Select>
          </label>
        </div>
      )}
      {bpm != null && found != null && found !== bpm && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Caption as="span">
            The backing track sounds like {found} BPM.
          </Caption>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onChange({ bpm: found, meter, countIn })}
          >
            Use {found}
          </Button>
        </div>
      )}
    </div>
  );
}
