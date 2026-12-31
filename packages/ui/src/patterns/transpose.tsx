// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowCounterClockwise,
  Minus,
  Plus,
  Power,
} from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import { Switch } from '../components/ui/switch';
import { Caption } from '../components/ui/text';
import { interval } from '../lib/transpose';

/** How the shifted guitar sounds, kept with the interval. */
export type TransposeSound = { smoothChords: boolean; keepTone: boolean };

export function TransposePanel({
  semitones,
  enabled,
  disabled,
  onChange,
  running,
  smoothChords,
  keepTone,
  onSound,
}: TransposeSound & {
  semitones: number;
  enabled: boolean;
  disabled: boolean;
  running: boolean;
  onChange: (semitones: number, enabled: boolean) => void;
  onSound: (sound: TransposeSound) => void;
}) {
  const step = (value: number) => onChange(value, value !== 0);
  return (
    <section aria-label="Global transpose" className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <strong>Guitar transpose</strong>
        <Button
          variant={enabled ? 'default' : 'outline'}
          aria-label={enabled ? 'Guitar transpose On' : 'Guitar transpose Off'}
          aria-pressed={enabled}
          disabled={disabled || !semitones}
          onClick={() => onChange(semitones, !enabled)}
        >
          <Power />
          {enabled ? 'On' : 'Off'}
        </Button>
      </div>
      <div className="flex items-center justify-between gap-4">
        <Button
          variant="outline"
          size="icon"
          aria-label="Down one semitone"
          disabled={disabled || semitones <= -12}
          onClick={() => step(semitones - 1)}
        >
          <Minus />
        </Button>
        <div className="grid text-center">
          <output
            aria-label="Transpose interval"
            className="font-mono text-3xl font-semibold tabular-nums"
          >
            {interval(semitones)}
          </output>
          <Caption>
            {Math.abs(semitones) === 1 ? 'semitone' : 'semitones'}
          </Caption>
        </div>
        <Button
          variant="outline"
          size="icon"
          aria-label="Up one semitone"
          disabled={disabled || semitones >= 12}
          onClick={() => step(semitones + 1)}
        >
          <Plus />
        </Button>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {[-5, -2, -1, 0].map((value) => (
          <Button
            key={value}
            variant="outline"
            aria-label={
              value ? 'Transpose ' + interval(value) : 'Reset transpose'
            }
            disabled={disabled}
            onClick={() => step(value)}
          >
            {value ? interval(value) : <ArrowCounterClockwise />}
          </Button>
        ))}
      </div>
      <label className="flex items-center justify-between gap-3">
        <span>
          Smooth chords
          <Caption as="span" className="block">
            Steadier chords and low strings. Big upward shifts answer a little
            later.
          </Caption>
        </span>
        <Switch
          aria-label="Smooth chords"
          checked={smoothChords}
          disabled={disabled}
          onCheckedChange={(on) => onSound({ smoothChords: on, keepTone })}
        />
      </label>
      <label className="flex items-center justify-between gap-3">
        <span>
          Keep tone
          <Caption as="span" className="block">
            Less dull when tuned down, less thin when tuned up.
          </Caption>
        </span>
        <Switch
          aria-label="Keep tone"
          checked={keepTone}
          disabled={disabled}
          onCheckedChange={(on) => onSound({ smoothChords, keepTone: on })}
        />
      </label>
      <Caption>
        Shifts the live guitar before every preset. Pitch effects in the preset
        still apply. The tuner and backing track stay in their original key.
      </Caption>
      {!running && enabled && (
        <Caption>Ready for the next time audio starts.</Caption>
      )}
    </section>
  );
}
