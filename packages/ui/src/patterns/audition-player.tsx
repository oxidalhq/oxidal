// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Play, Stop } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { Caption } from '../components/ui/text';
import type { Take } from './audition';

export type LoadPreview = (
  context: AudioContext,
  take: Take,
  signal: AbortSignal,
) => Promise<AudioBuffer>;

type Playback = {
  context: AudioContext;
  abort: AbortController;
  select?: (label: string) => void;
};

function close(player: Playback | null) {
  player?.abort.abort();
  if (player && player.context.state !== 'closed') void player.context.close();
}

// The daemon has applied the preview gains. Loop from one start time and
// fade across the already running buffers without changing the rig.
function align(
  context: AudioContext,
  buffers: AudioBuffer[],
  takes: Take[],
  first: string,
) {
  if (
    buffers.length !== 3 ||
    buffers.some(
      (buffer) =>
        buffer.length !== buffers[0]?.length ||
        buffer.duration > 21 ||
        !buffer.length,
    )
  )
    throw new Error('Misaligned previews');
  const voices = buffers.map((buffer, index) => {
    const label = takes[index]!.label;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = context.createGain();
    gain.gain.value = label === first ? 1 : 0;
    source.connect(gain).connect(context.destination);
    return { source, gain, label };
  });
  const when = context.currentTime + 0.04;
  for (const voice of voices) voice.source.start(when);
  return (label: string) => {
    const at = context.currentTime;
    for (const voice of voices)
      voice.gain.gain.setTargetAtTime(label === voice.label ? 1 : 0, at, 0.008);
  };
}

export function AuditionPlayer({
  takes,
  load,
}: {
  takes: Take[];
  load: LoadPreview;
}) {
  const ref = useRef<Playback | null>(null);
  const [playing, setPlaying] = useState('');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  function stop() {
    close(ref.current);
    ref.current = null;
    setPlaying('');
    setLoading(false);
  }
  useEffect(() => {
    function hide() {
      if (document.hidden) stop();
    }
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      close(ref.current);
      ref.current = null;
    };
  }, []);

  async function play(label: string) {
    if (ref.current?.select) {
      ref.current.select(label);
      setPlaying(label);
      return;
    }
    if (ref.current) return;
    setFailed(false);
    setLoading(true);
    const abort = new AbortController();
    try {
      const context = new AudioContext();
      const player: Playback = { context, abort };
      ref.current = player;
      await context.resume();
      if (abort.signal.aborted) return;
      const buffers = await Promise.all(
        takes.map((take) => load(context, take, abort.signal)),
      );
      if (abort.signal.aborted) return;
      player.select = align(context, buffers, takes, label);
      setPlaying(label);
      setLoading(false);
    } catch {
      if (abort.signal.aborted) return;
      stop();
      setFailed(true);
    }
  }
  return (
    <div className="grid min-w-0 gap-2">
      <div className="grid grid-cols-3 gap-2">
        {takes.map(({ label }) => (
          <Button
            key={label}
            variant={playing === label ? 'default' : 'outline'}
            className="min-h-16 text-lg"
            disabled={loading}
            aria-pressed={playing === label}
            aria-label={'Play ' + label}
            onClick={() => void play(label)}
          >
            <Play weight="fill" aria-hidden="true" />
            {label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Caption role="status">
          {loading
            ? 'Loading three takes…'
            : playing
              ? 'Looping ' + playing + ' in this browser'
              : 'Matched levels · Switch at the same position'}
        </Caption>
        <Button
          variant="secondary"
          disabled={!playing && !loading}
          onClick={stop}
        >
          <Stop weight="fill" aria-hidden="true" />
          Stop
        </Button>
      </div>
      {failed && (
        <Caption role="alert">
          Could not play all three takes. Check browser audio and refresh the
          comparison.
        </Caption>
      )}
    </div>
  );
}
