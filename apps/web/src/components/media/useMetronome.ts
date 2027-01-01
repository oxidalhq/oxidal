// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * The device metronome for screens: its saved settings, the worker's beat and
 * a local beat clock that runs between the once-a-second readings.
 * @see docs/media.md#metronome
 */
import { useEffect, useRef, useState } from 'react';

import type { EdgeFigure } from '@oxidal/design-system/patterns/edge-lanes';
import type { Gap, Trainer } from '@oxidal/design-system/patterns/metronome';
import {
  type Accent,
  beatFigure,
  type MetronomeSettings as Shown,
} from '@oxidal/design-system/patterns/metronome-model';

import {
  type MetronomeRequest,
  type MetronomeState,
  sendMetronome,
} from '../../api';
import { friendlyError } from '../../lib/friendlyError';
import { refreshMonitorFeed, useMonitorFeed } from '../../monitorFeed';
import { useSessionMedia } from './sessionMedia';

export type Saved = MetronomeState['settings'];

export function shown(settings: Saved): Shown {
  return {
    bpm: settings.bpm_tenths / 10,
    beats: settings.beats,
    unit: settings.unit === 8 ? 8 : 4,
    accents: settings.accents.slice(0, settings.beats) as Accent[],
    subdivision: settings.subdivision,
    swing: settings.swing_percent,
    sound: settings.sound,
    level: settings.level_db,
    side: settings.side,
    visualOnly: settings.visual_only,
    countIn: Math.min(2, settings.count_in_bars) as 0 | 1 | 2,
  };
}
export function saved(next: Shown, base: Saved): Saved {
  const accents = [...next.accents, ...Array<Accent>(16).fill('normal')].slice(
    0,
    16,
  ) as Saved['accents'];
  return {
    ...base,
    bpm_tenths: Math.round(next.bpm * 10),
    beats: next.beats,
    unit: next.unit,
    accents,
    subdivision: next.subdivision,
    swing_percent: next.swing,
    sound: next.sound,
    level_db: next.level,
    side: next.side,
    visual_only: next.visualOnly,
    count_in_bars: next.countIn,
  };
}
export function trainerOf(settings: Saved, last: Trainer): Trainer {
  const t = settings.trainer;
  return t
    ? {
        on: true,
        startPercent: t.start_percent,
        step: t.step_tenths / 10,
        everyBars: t.every_bars,
      }
    : { ...last, on: false };
}
export function withTrainer(settings: Saved, t: Trainer): Saved {
  return {
    ...settings,
    trainer: t.on
      ? {
          start_percent: t.startPercent,
          step_tenths: Math.round(t.step * 10),
          every_bars: t.everyBars,
        }
      : null,
  };
}
export function gapOf(settings: Saved, last: Gap): Gap {
  const g = settings.gap;
  return g
    ? { on: true, play: g.play_bars, silent: g.silent_bars }
    : { ...last, on: false };
}
export function withGap(settings: Saved, g: Gap): Saved {
  return {
    ...settings,
    gap: g.on ? { play_bars: g.play, silent_bars: g.silent } : null,
  };
}

/** Settings edits wait this long so a slider drag sends one change. */
const SETTLE_MS = 200;

export function useMetronome() {
  const feed = useMonitorFeed(1000);
  const media = useSessionMedia();
  const [reply, setReply] = useState<MetronomeState | null>(null);
  const [draft, setDraft] = useState<Saved | null>(null);
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fed = feed.snapshot?.metronome ?? null;
  const state = reply && (!fed || reply.revision >= fed.revision) ? reply : fed;
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });
  useEffect(() => () => clearTimeout(timer.current), []);

  async function send(request: MetronomeRequest) {
    setError('');
    try {
      // One click at a time: the metronome takes over from the track's own.
      if (request.kind === 'start' && media.player?.click)
        await media.send({ kind: 'set_click', click: null });
      setReply(await sendMetronome(request));
    } catch (cause) {
      setError(friendlyError(cause, 'change the metronome'));
    } finally {
      refreshMonitorFeed();
    }
  }
  function change(settings: Saved) {
    setDraft(settings);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const current = latest.current;
      if (!current) return;
      void send({
        kind: 'settings',
        settings,
        expected_revision: current.revision,
      }).finally(() => setDraft(null));
    }, SETTLE_MS);
  }
  return {
    state,
    settings: draft ?? state?.settings ?? null,
    status: feed.snapshot?.audio?.monitoring?.metronome ?? null,
    statusAt: feed.at,
    statusAge: feed.snapshot?.audio_age_ms ?? 0,
    mono: feed.snapshot?.audio?.monitoring?.levels?.mono ?? false,
    tempoSource: feed.snapshot?.tempo?.source ?? null,
    disconnected: feed.disconnected,
    error,
    send,
    change,
  };
}

type Status = NonNullable<ReturnType<typeof useMetronome>['status']>;

/**
 * Bar and beat now, run on from the last reading at its tempo. The device's
 * click is the reference; this only draws it.
 */
export function useBeatClock(
  status: Status | null,
  at: number | null,
  ageMs: number,
): { bar: number; beat: number; countingIn: boolean } {
  const [index, setIndex] = useState(0);
  const running = !!status?.running && at != null;
  const period = status ? 600_000 / Math.max(300, status.bpm_tenths) : 500;
  const reported = status
    ? (status.bar - 1) * status.beats +
      status.beat +
      (status.phase_permille ?? 0) / 1000
    : 0;
  useEffect(() => {
    if (!running || at == null) return;
    let timeout: ReturnType<typeof setTimeout>;
    const step = () => {
      const current = reported + (performance.now() - at + ageMs) / period;
      setIndex(Math.floor(current));
      timeout = setTimeout(
        step,
        Math.max(5, (Math.floor(current) + 1 - current) * period),
      );
    };
    timeout = setTimeout(step, 0);
    return () => clearTimeout(timeout);
  }, [running, reported, at, ageMs, period]);
  if (!running || !status) return { bar: 1, beat: 0, countingIn: false };
  return {
    bar: Math.floor(index / status.beats) + 1,
    beat: index % status.beats,
    countingIn: status.counting_in,
  };
}

/** The beat for the chain canvas: the IN and OUT ring and the wires' tempo. */
export function useCanvasBeat(active: boolean) {
  const metronome = useMetronome();
  const { status } = metronome;
  const clock = useBeatClock(status, metronome.statusAt, metronome.statusAge);
  if (!active || !status?.running) return null;
  return {
    count: clock.bar * 64 + clock.beat,
    strong: clock.beat === 0,
    periodMs: 600_000 / Math.max(300, status.bpm_tenths),
  };
}

/** The bar and beat as one reading in the Rig's right margin. */
export function useBeatFigure(): EdgeFigure | null {
  const metronome = useMetronome();
  const { status } = metronome;
  const clock = useBeatClock(status, metronome.statusAt, metronome.statusAge);
  if (!status?.running) return null;
  return beatFigure({
    bar: clock.bar,
    beat: clock.beat,
    count: clock.bar * 64 + clock.beat,
    countingIn: clock.countingIn,
    silent: status.silent,
  });
}
