// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Switch } from '../components/ui/switch';
import { Caption } from '../components/ui/text';
import { cn } from '../lib/cn';
import type { BlockSource } from './block-source';

const lengthOf = (ms: number) =>
  ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;

/**
 * What a cab block's IR is, from the WAV file itself: an IR is a fixed
 * recording of a cabinet, from TONE3000 or uploaded by the player, so there is
 * no microphone to move. Another sound is another IR, or two on parallel paths.
 */
export function IrFacts({
  source,
  hint = false,
  className,
}: {
  source?: BlockSource;
  /** Also say how to change the sound. */
  hint?: boolean;
  className?: string;
}) {
  const audio = source?.kind === 'file' ? source.audio : undefined;
  const from = source?.kind === 'tone3000' ? 'From TONE3000' : 'Your IR';
  const facts = audio
    ? [
        `${audio.sampleRate / 1000} kHz`,
        `${audio.bits}-bit`,
        audio.channels === 1 ? 'mono' : `${audio.channels} channels`,
        lengthOf(audio.durationMs),
      ]
    : [];
  return (
    <div data-slot="ir-facts" className={cn('grid gap-0.5', className)}>
      <span className="font-mono text-xs tabular-nums">
        {[from, ...facts].join(' · ')}
      </span>
      {hint && (
        <Caption className="text-xs">
          To change the sound, choose another IR with Change…, or blend two cabs
          on parallel paths.
        </Caption>
      )}
    </div>
  );
}

/** The native engine reports why an IR plays in mono. @see docs/native-tone3000.md */
export function IrStereo({
  image,
  disabled,
  onChange,
}: {
  image: string;
  disabled?: boolean;
  onChange: (stereo: boolean) => void;
}) {
  const reasons: Record<string, string> = {
    'mono-file': 'The IR file is mono.',
    'mono-spread': 'Spread takes a mono feed from the IR.',
    'mono-output': 'The output is mono.',
    'mono-stereo-chains': 'Each stereo chain processes one channel.',
    'mono-dual-mono': 'Dual mono processes each input separately.',
    'mono-nam-after': 'A NAM block follows this IR.',
  };
  return image === 'stereo' || image === 'mono-user' ? (
    <label className="flex min-h-touch items-center justify-between gap-3">
      Stereo IR
      <Switch
        aria-label="Stereo IR"
        checked={image === 'stereo'}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </label>
  ) : (
    <Caption>Mono IR · {reasons[image] ?? image}</Caption>
  );
}

/** Native block meter values use dBFS; the two channels keep their identities. */
export function BlockOutputLevels({
  levels,
}: {
  levels: readonly [number, number];
}) {
  return (
    <div
      role="group"
      aria-label="Block output levels"
      className="flex flex-wrap gap-3 font-mono text-xs"
    >
      {levels.map((level, i) => (
        <span key={i}>
          {i === 0 ? 'L' : 'R'} {level.toFixed(1)} dBFS
        </span>
      ))}
    </div>
  );
}
