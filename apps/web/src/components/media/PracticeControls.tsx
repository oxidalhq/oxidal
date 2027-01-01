// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Practice tools in the backing player: waveform seek, an A–B loop, playback
 * speed that keeps pitch, and a click that follows the song.
 *
 * @see docs/media.md#song-preparation-and-practice-timing
 */
import { Metronome, Repeat, Waveform } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  Segment,
  SegmentedControl,
} from '@oxidal/design-system/components/segmented';
import { Switch } from '@oxidal/design-system/components/switch';
import { Caption } from '@oxidal/design-system/components/text';
import { SongWaveform } from '@oxidal/design-system/widgets/song-waveform';

import {
  type PracticeTiming,
  practiceTiming,
  sendMetronome,
  sendTempo,
} from '../../api';
import type { PlayerCommand } from '../../generated/contract';
import { deviceSentence } from '../../lib/friendlyError';
import { clock, spokenTime } from '../../lib/playerClock';
import { refreshMonitorFeed } from '../../monitorFeed';
import { PositionBar } from './PositionBar';
import { PracticeSections } from './PracticeSections';
import { usePlayerPosition, useProtect, useSessionMedia } from './sessionMedia';
import { useMetronome } from './useMetronome';

type ClickCommand = Extract<PlayerCommand, { kind: 'set_click' }>['click'];
const SPEEDS = [50, 75, 100, 125, 150];
/** Shortest loop the reader handles cleanly, in seconds. */
const MIN_LOOP = 0.25;

export function PracticeControls() {
  const {
    player,
    shown: playerState,
    send,
    pending,
    slow,
    sheet,
    setSheet,
  } = useSessionMedia();
  const metronome = useMetronome();
  const { at } = usePlayerPosition();
  const protect = useProtect();
  const track = player?.track;
  const id = track?.id;
  const [timing, setTiming] = useState<PracticeTiming | null>(null);
  const [local, setLocal] = useState<{ a: number; b: number | null } | null>(
    player?.range ?? null,
  );
  const click = player?.click ?? null;
  const [bpm, setBpm] = useState(
    click?.kind === 'manual' ? click.bpm_tenths / 10 : 120,
  );
  const [first, setFirst] = useState(
    click?.kind === 'manual' ? click.first_frame : 0,
  );
  // The metronome holds the level of both clicks.
  const level = click?.level_db ?? metronome.settings?.level_db ?? -12;
  const [follow, setFollow] = useState(
    click ? click.kind === 'detected' : true,
  );
  const manualBpm = click?.kind === 'manual' ? click.bpm_tenths / 10 : null;
  const manualFirst = click?.kind === 'manual' ? click.first_frame : null;
  const confirmedTiming =
    click?.kind === 'manual' ? `${manualBpm}:${manualFirst}` : click?.kind;
  const [lastTiming, setLastTiming] = useState(confirmedTiming);
  if (lastTiming !== confirmedTiming) {
    setLastTiming(confirmedTiming);
    if (click) setFollow(click.kind === 'detected');
    if (manualBpm !== null) setBpm(manualBpm);
    if (manualFirst !== null) setFirst(manualFirst);
  }
  const bpmEdited = useRef(false);
  const lastTap = useRef(-Infinity);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    let active = true;
    void practiceTiming(id).then(
      (value) => {
        if (active) setTiming(value);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [id]);

  if (!track || !player) return null;
  const { rate, frames } = track;
  const atFrame = Math.min(frames, Math.max(0, Math.round(at * rate)));
  const active = player.range ?? null;
  const shown = active ?? local;
  const minFrames = Math.round(MIN_LOOP * rate);
  const valid = (a: number, b: number | null): b is number =>
    b !== null && a >= 0 && b <= frames && b - a >= minFrames;
  const hasBeats = !!timing?.beats.length;
  const usesBeats = follow && hasBeats;
  const speed = player.speedPercent ?? 100;

  function setRange(a: number, b: number | null) {
    setLocal({ a, b });
    if (active && valid(a, b))
      void send({ kind: 'set_practice_range', range: { a, b } });
  }
  function setA() {
    const b = shown?.b ?? null;
    setRange(atFrame, b !== null && b - atFrame >= minFrames ? b : null);
  }
  function setB() {
    const a = shown?.a ?? 0;
    if (atFrame - a >= minFrames) setRange(a, atFrame);
    else setError('B must come after A. Move the playhead later, then Set B.');
  }
  function toggleLoop() {
    setError('');
    if (active) {
      setLocal(active);
      void send({ kind: 'set_practice_range', range: null });
    } else if (shown && valid(shown.a, shown.b))
      void send({
        kind: 'set_practice_range',
        range: { a: shown.a, b: shown.b },
      });
  }
  function clearLoop() {
    setLocal(null);
    if (active) void send({ kind: 'set_practice_range', range: null });
  }

  function clickSettings(
    next: Partial<{
      bpm: number;
      first: number;
      follow: boolean;
    }> = {},
  ): ClickCommand {
    const values = { bpm, first, follow, ...next };
    return values.follow && hasBeats && timing
      ? { kind: 'detected', timing: timing.source, level_db: level }
      : {
          kind: 'manual',
          bpm_tenths: Math.round(Math.min(300, Math.max(30, values.bpm)) * 10),
          first_frame: values.first,
          level_db: level,
        };
  }
  /** While the click is on, every change is sent at once. */
  function updateClick(next: Parameters<typeof clickSettings>[0] = {}) {
    if (click) void send({ kind: 'set_click', click: clickSettings(next) });
  }

  async function analyse() {
    if (!id) return;
    setWorking(true);
    setError('');
    try {
      const result = await practiceTiming(id, true);
      setTiming(result);
      if (result?.bpm != null) setBpm(result.bpm);
      setFollow(!!result?.beats.length);
    } catch (cause) {
      setError(deviceSentence(cause, 'analyse the song'));
    } finally {
      setWorking(false);
    }
  }

  /** Half- or double-time correction: a steady click from the first beat. */
  function retempo(factor: number) {
    if (timing?.bpm == null) return;
    const tempo = Math.round(timing.bpm * factor * 10) / 10;
    if (tempo < 30 || tempo > 300) {
      setError('That tempo is outside 30 to 300 BPM.');
      return;
    }
    const start = timing.beats[0] ?? first;
    setBpm(tempo);
    setFirst(start);
    setFollow(false);
    updateClick({ bpm: tempo, first: start, follow: false });
  }

  async function tap() {
    setError('');
    try {
      const now = performance.now();
      const second = now - lastTap.current <= 1500;
      lastTap.current = now;
      const state = await sendTempo({ kind: 'tap' });
      // One press measures nothing, so the click keeps its tempo.
      if (second && state.source === 'tap' && state.bpm != null) {
        setBpm(state.bpm);
        setFollow(false);
        updateClick({ bpm: state.bpm, follow: false });
      }
    } catch (cause) {
      setError(deviceSentence(cause, 'tap the tempo'));
    }
  }

  const region =
    shown && shown.b !== null ? { a: shown.a / rate, b: shown.b / rate } : null;
  const length = frames / rate;

  return (
    <section
      className="grid min-w-0 content-start gap-3"
      aria-labelledby="practice-title"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 [&>h2]:m-0 [&>h3]:m-0 [&>h3]:text-base [&>h3]:font-semibold">
        <h3 id="practice-title">Practice</h3>
        {timing && (
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <Caption as="span">
              {timing.bpm == null
                ? 'Tempo uncertain'
                : `Found about ${Math.round(timing.bpm)} BPM`}
            </Caption>
            {timing.bpm != null && (
              <>
                <Button
                  variant="ghost"
                  className="min-w-10"
                  aria-label={`½× tempo: ${Math.round(timing.bpm / 2)} BPM`}
                  title="The song feels half as fast"
                  onClick={() => retempo(0.5)}
                >
                  ½×
                </Button>
                <Button
                  variant="ghost"
                  className="min-w-10"
                  aria-label={`2× tempo: ${Math.round(timing.bpm * 2)} BPM`}
                  title="The song feels twice as fast"
                  onClick={() => retempo(2)}
                >
                  2×
                </Button>
              </>
            )}
          </span>
        )}
      </div>

      {timing?.peaks.length ? (
        <SongWaveform
          peaks={timing.peaks}
          duration={length}
          position={Math.min(length, at)}
          loop={region}
          looping={!!active}
          minLoop={MIN_LOOP}
          readOnly={slow || playerState === 'unavailable'}
          describe={(time) => `${spokenTime(time)} of ${spokenTime(length)}`}
          onSeek={(time) =>
            void send({ kind: 'seek_to', frame: Math.round(time * rate) })
          }
          onLoop={(loop) =>
            setRange(
              Math.round(loop.a * rate),
              Math.min(frames, Math.round(loop.b * rate)),
            )
          }
        />
      ) : (
        <>
          {!slow && <PositionBar disabled={playerState === 'unavailable'} />}
          <Button
            variant="outline"
            disabled={protect || working}
            onClick={() => void analyse()}
          >
            <Waveform aria-hidden="true" />
            {working ? 'Analysing…' : 'Show waveform and find the tempo'}
          </Button>
        </>
      )}

      <div
        className="flex min-w-0 flex-wrap items-center gap-2"
        role="group"
        aria-label="A–B loop"
      >
        <Button variant="outline" disabled={pending} onClick={setA}>
          Set A
          <Caption
            as="span"
            className="font-mono text-sm whitespace-nowrap tabular-nums"
          >
            {shown ? clock(shown.a / rate) : '–'}
          </Caption>
        </Button>
        <Button variant="outline" disabled={pending} onClick={setB}>
          Set B
          <Caption
            as="span"
            className="font-mono text-sm whitespace-nowrap tabular-nums"
          >
            {shown?.b != null ? clock(shown.b / rate) : '–'}
          </Caption>
        </Button>
        <Button
          variant="outline"
          aria-pressed={!!active}
          disabled={pending || (!active && !(shown && valid(shown.a, shown.b)))}
          onClick={toggleLoop}
        >
          <Repeat aria-hidden="true" />
          Loop A–B
        </Button>
        {shown && (
          <Button variant="ghost" disabled={pending} onClick={clearLoop}>
            Clear
          </Button>
        )}
      </div>

      <PracticeSections
        track={track}
        frame={atFrame}
        selection={shown}
        protectedMode={protect}
        onLoop={(range) => {
          void send({ kind: 'set_practice_range', range }, track.id).then(
            (applied) => {
              if (applied) setLocal(range ?? active);
            },
          );
        }}
      />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-[4.5rem] text-sm font-semibold">Speed</span>
        <SegmentedControl
          aria-label="Playback speed"
          value={String(speed)}
          onValueChange={(value) => {
            if (value) void send({ kind: 'set_speed', percent: Number(value) });
          }}
        >
          {SPEEDS.map((percent) => (
            <Segment
              key={percent}
              value={String(percent)}
              disabled={pending}
              aria-label={`${percent / 100} times speed`}
            >
              {percent / 100}×
            </Segment>
          ))}
        </SegmentedControl>
      </div>

      <div
        className="grid min-w-0 content-start gap-3"
        role="group"
        aria-label="Click"
      >
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <label className="flex min-w-0 flex-wrap items-center gap-2">
            <Metronome aria-hidden="true" />
            <span className="min-w-[4.5rem] text-sm font-semibold">Click</span>
            <Switch
              aria-label="Click"
              checked={!!click}
              disabled={pending}
              onCheckedChange={(on) => {
                void send({
                  kind: 'set_click',
                  click: on ? clickSettings() : null,
                }).then((sent) => {
                  // One click at a time: this one replaces the metronome.
                  if (sent && on)
                    void sendMetronome({ kind: 'stop' }).then(
                      refreshMonitorFeed,
                      () => {},
                    );
                });
              }}
            />
          </label>
          <Button
            variant="ghost"
            onClick={() =>
              setSheet({
                kind: 'metronome',
                ...(sheet?.kind === 'player' && { back: 'player' as const }),
              })
            }
          >
            Metronome
          </Button>
        </div>
        {hasBeats && (
          <SegmentedControl
            aria-label="Click timing"
            value={usesBeats ? 'beats' : 'steady'}
            onValueChange={(value) => {
              if (!value) return;
              setFollow(value === 'beats');
              updateClick({ follow: value === 'beats' });
            }}
          >
            <Segment value="beats">Follow the song</Segment>
            <Segment value="steady">Steady tempo</Segment>
          </SegmentedControl>
        )}
        {!usesBeats && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 [&>input]:min-h-touch [&>input]:max-w-20 [&>input]:rounded-md [&>input]:border [&>input]:border-input [&>input]:px-2">
              <span className="min-w-[4.5rem] text-sm font-semibold">BPM</span>
              <input
                type="number"
                inputMode="decimal"
                min={30}
                max={300}
                step={0.1}
                value={bpm}
                onChange={(event) => {
                  if (Number.isFinite(event.target.valueAsNumber)) {
                    bpmEdited.current = true;
                    setBpm(event.target.valueAsNumber);
                  }
                }}
                onBlur={() => {
                  if (bpmEdited.current && bpm !== manualBpm) updateClick();
                  bpmEdited.current = false;
                }}
              />
            </label>
            <Button variant="outline" onClick={() => void tap()}>
              Tap
            </Button>
            <Button
              variant="outline"
              title="Make the playhead the first beat"
              onClick={() => {
                const frame = Math.min(frames - 1, atFrame);
                setFirst(frame);
                updateClick({ first: frame });
              }}
            >
              Beat 1 here
              <Caption
                as="span"
                className="font-mono text-sm whitespace-nowrap tabular-nums"
              >
                {clock(first / rate)}
              </Caption>
            </Button>
          </div>
        )}
        {!timing && !working && (
          <Caption>
            Find the tempo to show the waveform and let the click follow the
            song.
          </Caption>
        )}
        {timing && !hasBeats && (
          <Button
            variant="ghost"
            disabled={protect || working}
            onClick={() => void analyse()}
          >
            {working ? 'Analysing…' : 'Find the tempo again'}
          </Button>
        )}
      </div>
      {error && <Caption role="alert">{error}</Caption>}
    </section>
  );
}
