// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Play, Stop } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { FormField, FormGrid } from '../components/ui/form-layout';
import { Caption } from '../components/ui/text';
import type { Take } from './audition';

export type LoadPreview = (
  context: AudioContext,
  take: Take,
  signal: AbortSignal,
) => Promise<AudioBuffer>;

export type BackingPreview = {
  tracks: { id: string; title: string; seconds: number }[];
  load: (
    context: AudioContext,
    id: string,
    start: number,
    seconds: number,
    signal: AbortSignal,
  ) => Promise<AudioBuffer>;
};

type Playback = {
  context: AudioContext;
  abort: AbortController;
  select?: (label: string) => void;
  backingGain?: GainNode;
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
  seconds: number,
  backing?: AudioBuffer,
  level = 0,
) {
  if (
    !(seconds >= 2 && seconds <= 20) ||
    buffers.length !== 3 ||
    buffers.some(
      (buffer) =>
        buffer.length !== buffers[0]?.length ||
        buffer.duration > seconds + 3.1 ||
        buffer.duration < seconds - 0.01 ||
        !buffer.length,
    )
  )
    throw new Error('Misaligned previews');
  const duration = buffers[0]!.duration;
  if (
    backing &&
    (!backing.length || Math.abs(backing.duration - seconds) > 0.01)
  )
    throw new Error('Incomplete backing section');
  // Resampling can change the length by a few frames. Use the same loop
  // end for all four sources so timing stays fixed across repetitions.
  // A native reamp may include a three-second tail after the DI ends.
  // Preserve it solo and use only the shared DI interval for a mix.
  const end = backing
    ? Math.min(duration, backing.duration, seconds)
    : duration;
  const guitar = backing ? 0.5 : 1;
  const voices = buffers.map((buffer, index) => {
    const label = takes[index]!.label;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = context.createGain();
    source.loopEnd = end;
    gain.gain.value = label === first ? guitar : 0;
    source.connect(gain).connect(context.destination);
    return { source, gain, label };
  });
  let backingGain: GainNode | undefined;
  let backingSource: AudioBufferSourceNode | undefined;
  if (backing) {
    backingSource = context.createBufferSource();
    backingSource.buffer = backing;
    backingSource.loop = true;
    backingSource.loopEnd = end;
    backingGain = context.createGain();
    backingGain.gain.value = level;
    backingSource.connect(backingGain).connect(context.destination);
  }
  const when = context.currentTime + 0.04;
  backingSource?.start(when);
  for (const voice of voices) voice.source.start(when);
  return {
    backingGain,
    select: (label: string) => {
      const at = context.currentTime;
      for (const voice of voices)
        voice.gain.gain.setTargetAtTime(
          label === voice.label ? guitar : 0,
          at,
          0.008,
        );
    },
  };
}

export function AuditionPlayer({
  takes,
  load,
  backing,
  seconds,
}: {
  takes: Take[];
  load: LoadPreview;
  backing?: BackingPreview;
  seconds: number;
}) {
  const ref = useRef<Playback | null>(null);
  const [playing, setPlaying] = useState('');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [song, setSong] = useState('');
  const [offset, setOffset] = useState('0');
  const [level, setLevel] = useState(60);
  const [muted, setMuted] = useState(false);
  const track = backing?.tracks.find((t) => t.id === song);
  const start = Number(offset);
  const valid =
    !song ||
    (!!track &&
      !!offset &&
      Number.isFinite(start) &&
      start >= 0 &&
      start + seconds <= track.seconds);
  function volume(value: number, silent: boolean) {
    setLevel(value);
    setMuted(silent);
    const player = ref.current;
    player?.backingGain?.gain.setTargetAtTime(
      silent ? 0 : value / 200,
      player.context.currentTime,
      0.008,
    );
  }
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
      const [buffers, backingBuffer] = await Promise.all([
        Promise.all(takes.map((take) => load(context, take, abort.signal))),
        song && backing
          ? backing.load(context, song, start, seconds, abort.signal)
          : undefined,
      ]);
      if (abort.signal.aborted) return;
      Object.assign(
        player,
        align(
          context,
          buffers,
          takes,
          label,
          seconds,
          backingBuffer,
          muted ? 0 : level / 200,
        ),
      );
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
      {backing && (backing.tracks.length > 0 || !!song) && (
        <>
          <FormGrid className="my-0 gap-3">
            <FormField>
              Preview backing
              <select
                value={song}
                onChange={(e) => {
                  stop();
                  setSong(e.target.value);
                  setOffset('0');
                  setMuted(false);
                  setFailed(false);
                }}
              >
                <option value="">Solo</option>
                {song && !track && (
                  <option value={song} disabled>
                    Backing unavailable
                  </option>
                )}
                {backing.tracks.map((t) => (
                  <option
                    key={t.id}
                    value={t.id}
                    disabled={t.seconds < seconds}
                  >
                    {t.title}
                  </option>
                ))}
              </select>
            </FormField>
            {track && (
              <FormField>
                Backing start (seconds)
                <input
                  type="number"
                  min={0}
                  max={track.seconds - seconds}
                  step="any"
                  value={offset}
                  onChange={(e) => {
                    stop();
                    setOffset(e.target.value);
                    setFailed(false);
                  }}
                />
              </FormField>
            )}
          </FormGrid>
          {track && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <FormField>
                  Backing level · {level}%
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={level}
                    disabled={loading}
                    aria-label="Backing level"
                    onChange={(e) => volume(Number(e.target.value), false)}
                  />
                </FormField>
                <Button
                  variant="outline"
                  disabled={loading}
                  aria-pressed={muted}
                  onClick={() => volume(level, !muted)}
                >
                  Mute backing
                </Button>
              </div>
              <Caption>
                Loop a {seconds}s mono backing clip with all three takes in this
                browser. Mute to compare at the same guitar level.
              </Caption>
            </>
          )}
          {!valid && (
            <Caption role="alert">
              {track
                ? `Choose a start with ${seconds}s remaining in the backing.`
                : 'This track is no longer available. Choose Solo or another backing.'}
            </Caption>
          )}
        </>
      )}
      <div className="grid grid-cols-3 gap-2">
        {takes.map(({ label }) => (
          <Button
            key={label}
            variant={playing === label ? 'default' : 'outline'}
            className="min-h-16 text-lg"
            disabled={loading || !valid}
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
            ? song
              ? 'Loading takes and backing…'
              : 'Loading three takes…'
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
          {song
            ? 'Could not play the mix. Try another backing section or choose Solo.'
            : 'Could not play all three takes. Check browser audio and refresh the comparison.'}
        </Caption>
      )}
    </div>
  );
}
