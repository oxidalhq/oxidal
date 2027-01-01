// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import {
  Fader,
  FaderRange,
  FaderThumb,
  FaderTrack,
} from '../focus/audiocn/fader';
import { plainValue, typedValue } from '../lib/plugin';
import { readable } from '../lib/readable';

export type SettingProps = {
  name: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  /** Kept from 0 to 1 and shown from 0 to 100 %. */
  percent?: boolean;
  /** The value that means the setting does nothing. */
  offAt?: number;
  log: boolean;
  reset: number;
  disabled: boolean;
  begin?: () => void;
  end?: () => void;
  cancel?: () => void;
  change: (value: number) => void;
};

/**
 * One setting as a wide bar with its name and value inside it. Drag anywhere
 * on the bar, double tap it to go back to the saved value, or tap the value
 * to type one.
 */
export function SettingBar({
  name,
  label,
  value,
  min,
  max,
  step,
  unit,
  percent,
  offAt,
  log,
  reset,
  disabled,
  begin,
  end,
  cancel,
  change,
}: SettingProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const text =
    plainValue({ percent, offAt }, value) ??
    `${readable(value)} ${unit}`.trim();
  const finish = (apply: boolean) => {
    const typed = typedValue({ percent, offAt }, draft ?? '');
    setDraft(null);
    if (apply && typed !== null) change(Math.min(max, Math.max(min, typed)));
  };
  return (
    <div
      className="flex h-11 min-w-0 overflow-hidden rounded-md border border-border bg-muted/40 focus-within:ring-2 focus-within:ring-ring/50"
      onDoubleClick={(event) => {
        if (!disabled && !(event.target as Element).closest('button, input'))
          change(reset);
      }}
    >
      <div
        className="relative min-w-0 flex-1"
        onPointerDown={disabled ? undefined : begin}
        onPointerUp={end}
        onPointerCancel={() => {
          cancel?.();
          end?.();
        }}
      >
        <Fader
          aria-label={`${name} ${label}`}
          className="h-full flex-row items-center gap-0 [--fader-thumb-size:2px] [--fader-track-size:2.75rem]"
          min={min}
          max={max}
          step={step}
          largeStep={step * 10}
          fineStep={step}
          taper={log ? 'log' : 'linear'}
          detents={[]}
          origin={min}
          resetValue={reset}
          format={(n) =>
            plainValue({ percent, offAt }, n) ?? `${readable(n)} ${unit}`.trim()
          }
          disabled={disabled}
          value={value}
          onValueChange={change}
        >
          <FaderTrack className="rounded-none bg-transparent">
            <FaderRange className="rounded-none bg-primary/35" />
            {/* The edge of the fill marks the value: a line would cross the name. */}
            <FaderThumb className="h-11 w-0.5 rounded-none bg-transparent shadow-none ring-0" />
          </FaderTrack>
        </Fader>
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex max-w-full items-center truncate text-sm font-medium">
          {label}
        </span>
      </div>
      {draft === null ? (
        <button
          type="button"
          aria-label={`Type ${name} ${label}, now ${text}`}
          disabled={disabled}
          className="shrink-0 px-2.5 text-right font-mono text-sm whitespace-nowrap tabular-nums outline-none focus-visible:bg-muted"
          onClick={() =>
            setDraft(String(readable(percent ? value * 100 : value)))
          }
        >
          {text}
        </button>
      ) : (
        <input
          aria-label={`${name} ${label}${unit ? ` in ${unit}` : ''}`}
          inputMode="decimal"
          className="w-20 shrink-0 bg-background px-2 text-right font-mono text-sm outline-none"
          autoFocus
          value={draft}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') finish(true);
            if (event.key === 'Escape') finish(false);
          }}
        />
      )}
    </div>
  );
}
