// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  BookOpen,
  CaretLeft,
  CaretRight,
  Metronome,
  MusicNotes,
  Pause,
  Play,
  X,
} from '@phosphor-icons/react';
import { useSyncExternalStore } from 'react';

import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import { Switch } from '../components/ui/switch';
import { Caption } from '../components/ui/text';
import type { useBacking } from './use-backing';

const cues = ['Verse', 'Bridge', 'Solo', 'Outro'];
const sections = [
  ['Em7', 'Cmaj7', 'G', 'D/F♯'],
  ['Am7', 'C', 'D', 'B7'],
  ['G', 'D', 'Em7', 'C'],
  ['Em', 'G', 'D', 'Em'],
];
const repriseSections = [
  ['Em7', 'D', 'Cmaj7', 'B7'],
  ['C', 'G', 'Am', 'B7'],
  ['G', 'D', 'Em7', 'C'],
  ['C', 'D', 'Em', 'Em'],
];
export function Chords({
  reprise,
  page,
  turn,
  close,
}: {
  reprise: boolean;
  page: number;
  turn: (next: number) => void;
  close: () => void;
}) {
  return (
    <aside className="rf-chart" aria-label="Chord sheet">
      <div className="rf-chart-info flex items-center justify-between pl-3">
        <small>
          {page + 1} / {sections.length}
        </small>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Hide chart"
          onClick={close}
        >
          <X />
        </Button>
      </div>
      <div className="rf-chords">
        {(reprise ? repriseSections : sections)[page]!.map((chord, i) => (
          <b key={i}>{chord}</b>
        ))}
      </div>
      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous chart page"
          disabled={!page}
          onClick={() => turn(page - 1)}
        >
          <CaretLeft />
        </Button>
        <span className="rf-section-name text-sm">{cues[page]}</span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next chart page"
          disabled={page === sections.length - 1}
          onClick={() => turn(page + 1)}
        >
          <CaretRight />
        </Button>
      </div>
    </aside>
  );
}
export function ScenePicker({
  scenes,
  current,
  recall,
}: {
  scenes: string[];
  current: number;
  recall: (index: number) => void;
}) {
  return (
    <div className="rf-scenes" role="group" aria-label="Recall scene">
      {scenes.map((scene, i) => (
        <Button
          variant={current === i ? 'default' : 'outline'}
          key={i}
          aria-pressed={current === i}
          onClick={() => recall(i)}
        >
          <small>{String(i + 1).padStart(2, '0')}</small>
          {scene}
        </Button>
      ))}
    </div>
  );
}

function Position({ clock }: Backing) {
  const time = useSyncExternalStore(clock.subscribe, clock.read);
  return (
    <span className="font-mono text-sm tabular-nums">
      {Math.floor(time / 60)}:{String(time % 60).padStart(2, '0')}
    </span>
  );
}
type Backing = ReturnType<typeof useBacking>;
export function Transport({
  media,
  open,
  showChart,
  chart,
}: {
  media: Backing;
  open: () => void;
  showChart: () => void;
  chart: boolean;
}) {
  return (
    <div className="rf-row rf-paper" role="group" aria-label="Backing track">
      <Button
        variant="ghost"
        size="icon"
        aria-label={media.playing ? 'Pause backing' : 'Play backing'}
        onClick={() => media.play(!media.playing)}
      >
        {media.playing ? <Pause weight="fill" /> : <Play weight="fill" />}
      </Button>
      <Button
        variant="ghost"
        className="px-2"
        title="Player and stems"
        onClick={open}
      >
        <MusicNotes className="rf-extra" />
        <span className="sr-only">Player and stems</span>
        {media.loop !== null && (
          <span aria-label={'Looping ' + cues[media.loop]}>↻</span>
        )}
        <Position {...media} />
        <span className="rf-extra flex items-center gap-1">
          <Metronome />
          {media.click ? media.bpm + ' BPM' : 'Off'}
        </span>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Chord sheet"
        aria-pressed={chart}
        onClick={showChart}
      >
        <BookOpen />
      </Button>
    </div>
  );
}
export function Mixer({
  media,
  page,
  turn,
  openMetronome,
}: {
  media: Backing;
  page: number;
  turn: (n: number) => void;
  /** The click's level is set in the metronome, so only its switch stays here. */
  openMetronome?: () => void;
}) {
  return (
    <div className="grid gap-3">
      <Caption>
        Midnight Run · {media.reprise ? 'Entry 09 · Reprise' : 'Entry 08'} ·
        Simulated playback
      </Caption>
      <div className="grid grid-cols-2 gap-2">
        {cues.map((name, i) => (
          <Button
            key={name}
            variant={page === i ? 'default' : 'outline'}
            aria-pressed={page === i}
            onClick={() => turn(i)}
          >
            {name}
          </Button>
        ))}
      </div>
      <Button
        variant="outline"
        aria-pressed={media.loop === page}
        onClick={() => media.toggleLoop(page)}
      >
        {media.loop === page ? 'Stop loop' : 'Loop ' + cues[page] + ' · 16 s'}
      </Button>
      {media.loop !== null && media.loop !== page && (
        <Button variant="ghost" onClick={() => media.toggleLoop(media.loop!)}>
          Stop {cues[media.loop]} loop
        </Button>
      )}
      <Caption>
        Chart cues leave the scene unchanged. Loop starts at the selected cue.
      </Caption>
      <div className="grid gap-1">
        {['Drums', 'Bass', 'Guitar'].map((s, i) => (
          <div
            key={s}
            className="flex items-center justify-between border-b border-border"
          >
            <span>{s}</span>
            <Button
              variant="ghost"
              aria-pressed={!media.stems[i]}
              aria-label={s + ' · ' + (media.stems[i] ? 'Playing' : 'Muted')}
              onClick={() =>
                media.setStems(media.stems.map((on, j) => (i === j ? !on : on)))
              }
            >
              {media.stems[i] ? 'Playing' : 'Muted'}
            </Button>
          </div>
        ))}
      </div>
      <label className="flex items-center justify-between">
        {openMetronome
          ? `Song click · ${media.bpm} BPM`
          : 'Song click · 120 BPM'}
        <Switch checked={media.click} onCheckedChange={media.setClick} />
      </label>
      {openMetronome ? (
        <Button variant="outline" onClick={openMetronome}>
          <Metronome />
          Metronome
        </Button>
      ) : (
        <>
          <Slider
            label="Click level"
            readout={media.level + ' dB'}
            value={[media.level]}
            min={-60}
            max={0}
            onValueChange={([v]) => media.setLevel(v ?? media.level)}
          />
          <Caption>
            Follows the backing track. Adjusting level leaves the tempo alone.
          </Caption>
        </>
      )}
    </div>
  );
}
