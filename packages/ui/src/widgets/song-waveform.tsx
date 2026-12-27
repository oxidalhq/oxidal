// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useMemo, useRef, useState } from 'react';

import {
  Waveform,
  WaveformCanvas,
  WaveformCursor,
  WaveformHover,
  WaveformRegion,
} from '../focus/audiocn/waveform';
import { cn } from '../lib/cn';
import { formatTime } from '../lib/time';

type Loop = { a: number; b: number };

/**
 * A song's waveform. Tap or drag it to move the playhead, which seeks once on
 * release; drag the edges of the loop to change it. All times are in seconds.
 * @see docs/interface.md
 */
export function SongWaveform({
  peaks,
  duration,
  position,
  loop,
  looping = false,
  minLoop = 0.25,
  readOnly = false,
  describe,
  onSeek,
  onLoop,
}: {
  /** Peak heights from 0 to 1, evenly spread across the song. */
  peaks: number[];
  duration: number;
  position: number;
  loop: Loop | null;
  looping?: boolean;
  minLoop?: number;
  readOnly?: boolean;
  /** The position in words, for a screen reader. */
  describe: (position: number) => string;
  onSeek: (position: number) => void;
  onLoop: (loop: Loop) => void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const [draft, setDraft] = useState<Loop | null>(null);
  const edit = useRef<Loop | null>(null);
  const shown = drag ?? position;
  // A quiet song still fills the height: draw it against its loudest point.
  const heights = useMemo(() => {
    const loudest = Math.max(0.01, ...peaks);
    return peaks.map((peak) => peak / loudest);
  }, [peaks]);
  const region = draft ?? loop;
  const change = (next: Loop | null) => {
    edit.current = next;
    setDraft(next);
  };
  const finish = () => {
    const next = edit.current;
    change(null);
    if (next) onLoop(next);
  };
  return (
    <div
      className="grid min-w-0 gap-1"
      // The loop's edges stop their own events, so hear them on the way down.
      onPointerUpCapture={finish}
      onPointerCancelCapture={() => change(null)}
      onKeyUpCapture={finish}
      onKeyDownCapture={(event) => {
        const page =
          event.key === 'PageUp' ? 30 : event.key === 'PageDown' ? -30 : 0;
        const onLoopEdge = (
          event.target as HTMLElement
        ).dataset.slot?.startsWith('waveform-region');
        if (!page || readOnly || onLoopEdge) return;
        event.preventDefault();
        onSeek(Math.min(duration, Math.max(0, position + page)));
      }}
    >
      <Waveform
        peaks={heights}
        duration={duration}
        currentTime={shown}
        onSeek={setDrag}
        onSeekCommitted={(to) => {
          setDrag(null);
          onSeek(to);
        }}
        onSeekCancelled={() => setDrag(null)}
        interactive={!readOnly}
        role={readOnly ? 'img' : 'slider'}
        aria-label="Position"
        aria-valuetext={readOnly ? undefined : describe(shown)}
        className="h-20 touch-pan-y [--waveform-progress:var(--color-brand)]"
        overlay={
          region && (
            <WaveformRegion
              start={region.a}
              end={region.b}
              minLength={minLoop}
              resizable={!readOnly}
              draggable={false}
              onValueChange={({ start, end }) => change({ a: start, b: end })}
              // Only the edges take the pointer: a tap inside the loop moves
              // the playhead like anywhere else.
              className={cn(
                '[&>[role=slider]]:pointer-events-auto',
                !looping && 'opacity-50',
              )}
            />
          )
        }
      >
        <WaveformCanvas />
        <WaveformCursor />
        {!readOnly && <WaveformHover />}
      </Waveform>
      <div
        className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums"
        aria-hidden="true"
      >
        <span>{formatTime(shown)}</span>
        <span>−{formatTime(Math.max(0, duration - shown))}</span>
      </div>
    </div>
  );
}
