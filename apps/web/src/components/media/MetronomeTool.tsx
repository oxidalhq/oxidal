// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * The Metronome tool: the approved panel and practice tools, wired to the
 * device metronome, with the tempo source choice underneath.
 * @see docs/media.md#metronome
 */
import { useState } from 'react';

import { Caption } from '@oxidal/design-system/components/text';
import {
  BeatDisplay,
  type Gap,
  MetronomePanel,
  MetronomePractice,
  type Trainer,
} from '@oxidal/design-system/patterns/metronome';

import { PerformanceTempo } from './PerformanceTempo';
import {
  gapOf,
  saved,
  shown,
  trainerOf,
  useBeatClock,
  useMetronome,
  withGap,
  withTrainer,
} from './useMetronome';

const SOURCES = { tap: 'Tap', song: 'Song', preset: 'Preset' } as const;

export function MetronomeTool() {
  const metronome = useMetronome();
  const { state, settings, status } = metronome;
  const { beat } = useBeatClock(
    status,
    metronome.statusAt,
    metronome.statusAge,
  );
  const [lastTrainer, setLastTrainer] = useState<Trainer>({
    on: false,
    startPercent: 80,
    step: 4,
    everyBars: 4,
  });
  const [lastGap, setLastGap] = useState<Gap>({
    on: false,
    play: 2,
    silent: 2,
  });
  if (!state || !settings)
    return <Caption role="status">Reading the metronome…</Caption>;
  const source =
    state.follows_tempo && metronome.tempoSource
      ? SOURCES[metronome.tempoSource]
      : 'Metronome';
  return (
    <div className="grid gap-6">
      {state.reason && <Caption role="status">{state.reason}</Caption>}
      <MetronomePanel
        settings={shown(settings)}
        onChange={(next) => metronome.change(saved(next, settings))}
        running={state.on}
        onToggle={() =>
          void metronome.send(
            state.on ? { kind: 'stop' } : { kind: 'start', count_in: false },
          )
        }
        beat={beat}
        monoOutput={metronome.mono}
        source={source}
      />
      <MetronomePractice
        target={settings.bpm_tenths / 10}
        current={(status?.bpm_tenths ?? settings.bpm_tenths) / 10}
        trainer={trainerOf(settings, lastTrainer)}
        onTrainer={(trainer) => {
          setLastTrainer(trainer);
          metronome.change(withTrainer(settings, trainer));
        }}
        gap={gapOf(settings, lastGap)}
        onGap={(gap) => {
          setLastGap(gap);
          metronome.change(withGap(settings, gap));
        }}
      />
      <PerformanceTempo />
      {metronome.error && <Caption role="alert">{metronome.error}</Caption>}
    </div>
  );
}

/** Perform: bar and beat, shown while the metronome is on. */
export function PerformBeat() {
  const metronome = useMetronome();
  const { state, settings, status } = metronome;
  const clock = useBeatClock(status, metronome.statusAt, metronome.statusAge);
  if (!state?.on || !settings) return null;
  const now = shown(settings);
  return (
    <BeatDisplay
      running={!!status?.running}
      bar={clock.bar}
      beat={clock.beat}
      accents={now.accents}
      settings={now}
      countingIn={clock.countingIn}
      onToggle={() => void metronome.send({ kind: 'stop' })}
      onBpm={(bpm) => metronome.change(saved({ ...now, bpm }, settings))}
    />
  );
}
