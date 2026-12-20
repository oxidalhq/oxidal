import { useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';

import { type CompareCursor, compareRig } from '../../api';
import { friendlyError } from '../../lib/friendlyError';

// Both loops start at the same audio clock time. Fade between them without
// sending any playback commands to the Pi. @see docs/audio.md
function startPair(context: AudioContext, data: ArrayBuffer, side: number) {
  const bytes = new DataView(data);
  const rate = bytes.getUint32(0, true);
  const frames = (data.byteLength - 4) / 8;
  if (
    rate < 8000 ||
    rate > 96000 ||
    !Number.isInteger(frames) ||
    frames < 1 ||
    frames > rate * 9
  )
    throw new Error('Invalid comparison');
  const voices = [0, 1].map((index) => {
    const buffer = context.createBuffer(2, frames, rate);
    for (let channel = 0; channel < 2; channel++) {
      const samples = buffer.getChannelData(channel);
      for (let i = 0; i < frames; i++)
        samples[i] =
          bytes.getInt16(4 + 8 * i + 4 * index + 2 * channel, true) / 32768;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = context.createGain();
    gain.gain.value = index === side ? 1 : 0;
    source.connect(gain).connect(context.destination);
    return { source, gain };
  });
  const when = context.currentTime + 0.04;
  voices.forEach(({ source }) => source.start(when));
  return (next: number) =>
    voices.forEach(({ gain }, i) =>
      gain.gain.setTargetAtTime(i === next ? 1 : 0, context.currentTime, 0.008),
    );
}

export function MatchedComparison({
  cursor,
  disabled,
}: {
  cursor: CompareCursor;
  disabled: boolean;
}) {
  const [data, setData] = useState<ArrayBuffer>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [side, setSide] = useState<number>();
  const request = useRef<AbortController | null>(null);
  const player = useRef<{
    context: AudioContext;
    select: (side: number) => void;
  } | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
      void player.current?.context.close();
    },
    [],
  );
  function stop() {
    void player.current?.context.close();
    player.current = null;
    setSide(undefined);
  }
  async function prepare() {
    const abort = new AbortController();
    request.current = abort;
    setBusy(true);
    setError('');
    try {
      const bytes = await compareRig(cursor, abort.signal);
      if (!abort.signal.aborted) setData(bytes);
    } catch (cause) {
      if (!abort.signal.aborted)
        setError(friendlyError(cause, 'prepare a matched comparison'));
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }
  function play(index: number) {
    let context: AudioContext | undefined;
    try {
      setError('');
      if (player.current) player.current.select(index);
      else if (data) {
        context = new AudioContext();
        player.current = { context, select: startPair(context, data, index) };
        const started = context;
        void started.resume().catch(() => {
          if (player.current?.context === started) {
            stop();
            setError('Browser audio is unavailable.');
          }
        });
      }
      setSide(index);
    } catch {
      void context?.close();
      setError('Browser audio is unavailable.');
    }
  }
  return (
    <section
      aria-label="Matched comparison"
      className="grid gap-2 rounded-md border p-2 text-xs"
    >
      <p>
        Same reference phrase at matched loudness. Plays in this browser.
        Preparing uses Pi processing time.
      </p>
      {data ? (
        <div className="flex flex-wrap gap-1">
          {['A · Saved', 'B · Edited'].map((label, i) => (
            <Button
              key={label}
              size="sm"
              variant={side === i ? 'default' : 'outline'}
              aria-pressed={side === i}
              onClick={() => play(i)}
            >
              {label}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            disabled={side == null}
            onClick={stop}
          >
            Stop
          </Button>
        </div>
      ) : (
        <Button
          variant="outline"
          disabled={busy || disabled}
          onClick={() => void prepare()}
        >
          {busy ? 'Preparing A/B…' : 'Prepare matched A/B'}
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
