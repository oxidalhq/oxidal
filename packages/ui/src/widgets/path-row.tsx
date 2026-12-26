// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Fader,
  FaderRange,
  FaderThumb,
  FaderTrack,
  FaderValue,
} from '../focus/audiocn/fader';
import {
  Knob,
  KnobDial,
  KnobLabel,
  KnobPointer,
  KnobRange,
  KnobTrack,
} from '../focus/audiocn/knob';
import { cn } from '../lib/cn';

/** The lowest level on the bar. At this level the path is off. */
export const PATH_OFF = -60;

/** Level in dB, pan from -1 (left) to 1 (right). */
export type PathSetting = { level: number; pan: number; invert: boolean };

const panText = (pan: number) => {
  const amount = Math.round(Math.abs(pan) * 100);
  return amount ? `${amount}% ${pan < 0 ? 'left' : 'right'}` : 'Centre';
};

/**
 * One path of a split: polarity, pan and a wide level bar with its value.
 * A change is sent once, when the finger or mouse is released.
 */
export function PathRow({
  path,
  name,
  value,
  max = 12,
  selected,
  disabled,
  onCommit,
  children,
}: {
  /** The path's number, counted from 1. */
  path: number;
  name?: string;
  value: PathSetting;
  /** The highest level, in dB. */
  max?: number;
  selected?: boolean;
  disabled?: boolean;
  onCommit: (value: PathSetting) => void;
  /** More actions for this path. */
  children?: ReactNode;
}) {
  const [level, setLevel] = useState<number | null>(null);
  const [pan, setPan] = useState<number | null>(null);
  const label = `Path ${path}`;
  return (
    <div
      role="group"
      aria-label={`${label} mix`}
      aria-current={selected || undefined}
      className={cn(
        'flex min-w-0 items-center gap-1.5 rounded-lg p-1',
        selected && 'bg-muted/40 ring-1 ring-ring ring-inset',
      )}
    >
      <span
        className="max-w-20 min-w-5 shrink-0 truncate text-center font-mono text-xs"
        title={name || label}
      >
        {name || path}
      </span>
      <Button
        size="icon-sm"
        variant={value.invert ? 'default' : 'ghost'}
        className="shrink-0"
        title="Invert polarity"
        aria-label={`Invert path ${path} polarity`}
        aria-pressed={value.invert}
        disabled={disabled}
        onClick={() => onCommit({ ...value, invert: !value.invert })}
      >
        Ø
      </Button>
      <Knob
        className="shrink-0 [--knob-size:2.25rem]"
        min={-1}
        max={1}
        step={0.05}
        origin={0}
        resetValue={0}
        sensitivity={160}
        disabled={disabled}
        format={panText}
        value={pan ?? value.pan}
        onValueChange={setPan}
        onValueCommitted={(next) => {
          setPan(null);
          const rounded = Math.round(next * 20) / 20;
          if (rounded !== value.pan) onCommit({ ...value, pan: rounded });
        }}
      >
        <KnobLabel className="sr-only">{label} pan</KnobLabel>
        <KnobDial title={`Pan · ${panText(pan ?? value.pan)}`}>
          <KnobTrack />
          <KnobRange />
          <KnobPointer />
        </KnobDial>
      </Knob>
      <Fader
        aria-label={`${label} level`}
        className="h-9 min-w-0 flex-1 flex-row items-center gap-0 overflow-hidden rounded-md border border-border bg-muted/40 [--fader-thumb-size:2px] [--fader-track-size:2.25rem]"
        min={PATH_OFF}
        max={max}
        step={0.5}
        taper="audio"
        resetValue={0}
        format={(db) => (db <= PATH_OFF ? 'Off' : db.toFixed(1) + ' dB')}
        disabled={disabled}
        value={level ?? Math.min(max, Math.max(PATH_OFF, value.level))}
        onValueChange={setLevel}
        onValueCommitted={(db) => {
          setLevel(null);
          if (db !== value.level) onCommit({ ...value, level: db });
        }}
      >
        <FaderTrack className="rounded-none bg-transparent">
          <FaderRange className="rounded-none bg-primary/35" />
          <FaderThumb className="h-9 w-0.5 rounded-none bg-primary ring-0" />
        </FaderTrack>
        <FaderValue
          editable
          className="h-9 rounded-none whitespace-nowrap text-foreground"
        />
      </Fader>
      {children}
    </div>
  );
}
