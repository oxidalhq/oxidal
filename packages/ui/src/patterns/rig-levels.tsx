// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useState } from 'react';

import { Button } from '../components/ui/button';

/** @see docs/audio.md */
export function OutputModePicker({
  mode,
  disabled,
  onChange,
}: {
  mode: 'Mono' | 'Summed mono' | 'Stereo' | 'Unknown';
  disabled?: boolean;
  onChange: (mono: boolean) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Output channels"
      className="grid grid-cols-2 gap-2"
    >
      {(['Mono', 'Stereo'] as const).map((label) => {
        const mono = label === 'Mono';
        const selected = mode !== 'Unknown' && mono === (mode !== 'Stereo');
        return (
          <Button
            key={label}
            type="button"
            aria-pressed={selected}
            variant={selected ? 'default' : 'outline'}
            disabled={disabled || mode === 'Mono' || mode === 'Unknown'}
            onClick={() => {
              if (!selected) onChange(mono);
            }}
          >
            {label}
          </Button>
        );
      })}
    </div>
  );
}

/** @see docs/audio.md */
export function EvenOutPresetPanel({
  preset,
  pending,
  running,
  measure,
  job,
  error,
}: {
  preset?: { id: string; kind: string } | null;
  pending: boolean;
  running: boolean;
  measure: () => void;
  job?: {
    running: boolean;
    current?: string | null;
    done: number;
    total: number;
    measured: number;
    error?: string | null;
    failed?: string[];
  };
  error?: string;
}) {
  return (
    <section className="grid gap-2 text-sm" aria-label="Preset loudness">
      <Button
        variant="outline"
        disabled={!preset || pending || running}
        onClick={() => void measure()}
      >
        Even out this preset
      </Button>
      <p className="text-xs text-muted-foreground">
        {preset
          ? `Measures saved version ${preset.id.slice(0, 10)}${preset.kind === 'rig' ? ' and all its scenes' : ''}. Save first to include live edits. The output level can change when measurement finishes.`
          : 'Save and play the preset first.'}
      </p>
      {job && (
        <p role="status">
          {job.running
            ? `Measuring ${job.current ?? '…'} · ${job.done}/${job.total}`
            : job.error ||
              job.failed?.join(' · ') ||
              `Measured ${job.measured} of ${job.total}`}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

/** @see docs/audio.md */
export function MatchedComparisonPanel({
  ready,
  side,
  play,
  stop,
  busy,
  disabled,
  prepare,
  error,
}: {
  ready: boolean;
  side?: number;
  play: (side: number) => void;
  stop: () => void;
  busy: boolean;
  disabled: boolean;
  prepare: () => void;
  error?: string;
}) {
  return (
    <section
      aria-label="Matched comparison"
      className="grid gap-2 rounded-md border p-2 text-xs"
    >
      <p>
        Same reference phrase at matched loudness. Plays in this browser.
        Preparing uses Pi processing time.
      </p>
      {ready ? (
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

/** A live reading is only a preview. Even out remains a separate action.
 * @see docs/audio.md#even-out
 */
export function RigLevelDetails({
  reading,
  target = -25,
  save,
  inspect,
  children,
}: {
  reading?: { lufs: number; offset_db: number };
  target?: number;
  save?: () => void;
  inspect?: () => Promise<number>;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [value, setValue] = useState<number>();
  const [error, setError] = useState('');
  async function check() {
    if (!inspect || busy) return;
    setBusy(true);
    setError('');
    try {
      setValue(await inspect());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Measurement unavailable.');
    } finally {
      setBusy(false);
    }
  }
  const db = value ?? (reading ? reading.lufs + reading.offset_db : undefined);
  return (
    <>
      <dl className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 border-y py-2 text-xs tabular-nums">
        <dt>{value != null ? 'Live edit preview' : 'Before manual boosts'}</dt>
        <dd className="text-right font-mono">
          {db == null ? '—' : db.toFixed(1) + ' LUFS'}
        </dd>
        <dt>Target</dt>
        <dd className="text-right font-mono">{target.toFixed(1)} LUFS</dd>
      </dl>
      {value != null && (
        <p role="status">
          {Math.abs(value - target) <= 1
            ? 'Within 1 dB of target'
            : Math.abs(value - target).toFixed(1) +
              ' dB ' +
              (value > target ? 'above' : 'below') +
              ' target'}
        </p>
      )}
      {save && (
        <Button variant="outline" onClick={save}>
          Save as copy
        </Button>
      )}
      {inspect && (
        <>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void check()}
          >
            {busy
              ? 'Measuring…'
              : reading || value != null
                ? 'Re-measure'
                : 'Measure now'}
          </Button>
          <p className="text-xs text-muted-foreground">
            Measure the current sound without saving or changing volume.
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <fieldset className="grid min-w-0" disabled={busy}>
        {children}
      </fieldset>
    </>
  );
}
