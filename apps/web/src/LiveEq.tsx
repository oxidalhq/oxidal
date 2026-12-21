// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { RelativeAdjustment as TouchAdjust } from '@oxidal/design-system/components/number-field';
import { cn } from '@oxidal/design-system/lib/cn';
import { nativeBandNames } from '@oxidal/design-system/lib/native-eq';
import { NativeBandGraph } from '@oxidal/design-system/widgets/native-band-graph';

import { AdjustmentDialog } from './AdjustmentDialog';
import { type AudioAction, type AudioState } from './api';
import { EditQueue } from './editQueue';
import { friendlyError } from './lib/friendlyError';

type Gesture = Extract<
  Extract<AudioAction, { kind: 'authoring' }>['action'],
  { kind: 'gesture' }
>['edit'];
type Edit = Extract<AudioAction, { kind: 'set_eq' }>['edit'];
type Band = NonNullable<AudioState['eq']>[number]['eq']['bands'][number];
type Field = 'freqHz' | 'gainDb' | 'q';
const fields = {
  freqHz: { label: 'Frequency', min: 20, max: 20000, step: 1, unit: 'Hz' },
  gainDb: { label: 'Gain', min: -15, max: 15, step: 0.1, unit: 'dB' },
  q: { label: 'Q', min: 0.1, max: 10, step: 0.01, unit: '' },
} as const;

/** Direct audible EQ. The same revision-owned queue powers touch preview and Cancel. */
type EqSession = Pick<AudioState, 'session' | 'revision' | 'eq'>;

export function LiveEq<S extends EqSession>({
  state,
  blockId,
  disabled,
  onChange,
  onEditing,
  send,
  gesture,
}: {
  state: S;
  blockId: string;
  disabled: boolean;
  onChange: (state: S) => void;
  onEditing: (editing: boolean) => void;
  send: (state: S, edit: Edit) => Promise<S>;
  gesture?: (state: S, edit: Gesture) => Promise<S>;
}) {
  const [index, setIndex] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{
    field: Field;
    value: number;
    baseline: number;
    session: string;
    revision: number;
  } | null>(null);
  const queue = useRef<EditQueue<S> | null>(null);
  const latest = useRef(0);
  const mounted = useRef(false);
  const cursor = useRef(state);
  const notify = useRef(onEditing);
  const ownsEdit = useRef(false);
  function markEditing(active: boolean) {
    if (ownsEdit.current === active) return;
    ownsEdit.current = active;
    notify.current(active);
  }
  useEffect(() => {
    notify.current = onEditing;
  }, [onEditing]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void queue.current?.finish(latest.current).catch(() => {});
      if (ownsEdit.current) {
        ownsEdit.current = false;
        notify.current(false);
      }
    };
  }, []);
  const row = state.eq?.find((item) => item.block_id === blockId);
  if (!row) return null;
  const selected = row.eq.bands[index];
  if (!selected) return null;
  const band: Band = selected;
  const stale =
    !!draft &&
    (state.session !== draft.session || state.revision > draft.revision);
  const locked = disabled || busy || stale;
  const display = (field: Field, value: number) =>
    `${Number(value.toFixed(field === 'freqHz' ? 0 : 2))} ${fields[field].unit}`.trim();
  function accept(next: S) {
    cursor.current = next;
    if (mounted.current) {
      setDraft((old) => (old ? { ...old, revision: next.revision } : old));
      onChange(next);
    }
  }
  async function apply(edit: Edit) {
    if (locked || draft) return;
    setBusy(true);
    markEditing(true);
    setError('');
    try {
      accept(await send(state, edit));
    } catch (cause) {
      setError(friendlyError(cause, 'change the EQ'));
    } finally {
      setBusy(false);
      markEditing(false);
    }
  }
  function open(field: Field) {
    if (locked || queue.current) return;
    const opening = band[field];
    const original: Band = { ...band };
    cursor.current = state;
    latest.current = opening;
    setDraft({
      field,
      value: opening,
      baseline: opening,
      session: state.session,
      revision: state.revision,
    });
    setError('');
    markEditing(true);
    const token = crypto.randomUUID();
    const ready = gesture
      ? gesture(cursor.current, {
          phase: 'begin',
          owner: 'eq',
          token,
          target: `eq:${blockId}:${index}:${field}`,
        }).then(accept)
      : Promise.resolve();
    void ready.catch((cause) => {
      if (mounted.current) setError(friendlyError(cause, 'change the EQ'));
    });
    queue.current = new EditQueue<S>(
      'eq',
      token,
      ready,
      async (edit) => {
        const value = edit.phase === 'cancel' ? opening : edit.value;
        const current = cursor.current.eq?.find(
          (item) => item.block_id === blockId,
        )?.eq.bands[index];
        if (!current)
          throw new Error('EQ target changed. Reopen this control.');
        if ((!gesture || edit.phase === 'preview') && current[field] === value)
          return cursor.current;
        const next = gesture
          ? await gesture(cursor.current, edit)
          : await send(cursor.current, {
              kind: 'band',
              index,
              band: { ...original, [field]: value },
            });
        cursor.current = next;
        return next;
      },
      accept,
      (cause) => {
        if (mounted.current) setError(friendlyError(cause, 'change the EQ'));
      },
    );
  }
  async function finish(cancel: boolean) {
    const active = queue.current;
    if (!active || busy) return;
    setBusy(true);
    try {
      if (cancel) await active.cancel();
      else await active.finish(latest.current);
    } catch (cause) {
      setError(friendlyError(cause, 'change the EQ'));
    } finally {
      queue.current = null;
      setBusy(false);
      setDraft(null);
      markEditing(false);
    }
  }
  function dragBand(index: number, initial: Band) {
    let current = state;
    let confirmed = initial;
    let pending: Band | undefined;
    let inFlight = false;
    let finished = false;
    let failed = false;
    setIndex(index);
    setError('');
    markEditing(true);
    // One request at a time. Each reply supplies the revision for the next
    // write. A recall, disconnect or refused edit ends this gesture.
    async function drain() {
      if (inFlight || failed || !mounted.current) return;
      inFlight = true;
      try {
        while (pending && mounted.current) {
          const band = pending;
          pending = undefined;
          if (band !== confirmed) {
            current = await send(current, { kind: 'band', index, band });
            confirmed = band;
            if (mounted.current) onChange(current);
          }
        }
      } catch (cause) {
        failed = true;
        if (mounted.current) setError(friendlyError(cause, 'change the EQ'));
      } finally {
        inFlight = false;
        if ((finished || failed) && mounted.current) markEditing(false);
      }
    }
    return (band: Band, end: boolean) => {
      if (failed) return;
      pending = band;
      finished = end;
      void drain();
    };
  }
  return (
    <section
      className="grid min-w-0 gap-2 rounded-lg border border-border p-2"
      aria-label="Block EQ"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold">EQ</h3>
        <Button
          size="sm"
          variant="outline"
          aria-pressed={row.eq.enabled}
          disabled={locked || !!draft}
          onClick={() =>
            void apply({ kind: 'enabled', value: !row.eq.enabled })
          }
        >
          {row.eq.enabled ? 'EQ on' : 'EQ off'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={locked || !!draft}
          onClick={() => void apply({ kind: 'pre', value: !row.eq.pre })}
        >
          <span className="sr-only">EQ position</span>
          {row.eq.pre ? 'Before model' : 'After model'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={locked || !!draft}
          onClick={() => void apply({ kind: 'reset' })}
        >
          Reset EQ
        </Button>
      </div>
      <NativeBandGraph
        key={`${state.session}:${blockId}`}
        bands={row.eq.bands}
        enabled={row.eq.enabled}
        disabled={locked || !!draft}
        selectedBand={index}
        onSelect={setIndex}
        onDrag={dragBand}
        onBand={(i, next) => {
          setIndex(i);
          void apply({ kind: 'band', index: i, band: next });
        }}
      />
      <div
        role="group"
        className="grid w-full max-w-sm grid-cols-6 gap-1"
        aria-label="EQ bands"
      >
        {nativeBandNames.map((name, i) => (
          <Button
            key={name}
            size="sm"
            className="min-w-0 px-1"
            variant={index === i ? 'secondary' : 'ghost'}
            aria-label={`EQ band ${name}`}
            aria-pressed={index === i}
            disabled={locked || !!draft}
            onClick={() => setIndex(i)}
          >
            {name}
          </Button>
        ))}
      </div>
      {(index === 0 || index === 5) && (
        <div className="flex flex-wrap gap-2">
          {(index === 0
            ? (['lowcut', 'lowshelf'] as const)
            : (['highshelf', 'highcut'] as const)
          ).map((type) => (
            <Button
              key={type}
              size="sm"
              variant="outline"
              aria-pressed={band.type === type}
              disabled={locked || !!draft}
              onClick={() =>
                void apply({ kind: 'band', index, band: { ...band, type } })
              }
            >
              {type.endsWith('cut') ? 'Cut' : 'Shelf'}
            </Button>
          ))}
        </div>
      )}
      <div
        role="group"
        aria-label={`Band ${nativeBandNames[index]} settings`}
        className="grid w-full max-w-sm grid-cols-3 gap-1.5"
      >
        {(Object.keys(fields) as Field[]).map((field) => (
          <Button
            variant="ghost"
            key={field}
            type="button"
            className={cn(
              'grid h-auto min-h-touch min-w-0 justify-start gap-0.5 rounded-md border border-border bg-background px-2 py-1.5 text-left',
              '[&>span]:text-xs [&>span]:text-muted-foreground [&>strong]:font-mono [&>strong]:text-sm [&>strong]:font-medium [&>strong]:tabular-nums',
            )}
            aria-haspopup="dialog"
            disabled={
              locked ||
              !!draft ||
              (field === 'gainDb' && band.type.endsWith('cut'))
            }
            onClick={() => open(field)}
          >
            <span className="sr-only">Adjust EQ</span>
            <span>{fields[field].label}</span>
            <strong>{display(field, band[field])}</strong>
          </Button>
        ))}
      </div>
      {error && !draft && (
        <p
          role="alert"
          className="mb-4 min-w-0 rounded-lg border border-destructive px-3 py-2.5 wrap-anywhere text-destructive"
        >
          {error}
        </p>
      )}
      {draft && (
        <AdjustmentDialog
          title={`EQ · ${fields[draft.field].label}`}
          onCancel={() => void finish(true)}
        >
          {error && (
            <p
              role="alert"
              className="mb-4 min-w-0 rounded-lg border border-destructive px-3 py-2.5 wrap-anywhere text-destructive"
            >
              {error}
            </p>
          )}
          <TouchAdjust
            label={`EQ ${fields[draft.field].label}`}
            value={draft.value}
            baseline={draft.baseline}
            min={fields[draft.field].min}
            max={fields[draft.field].max}
            step={fields[draft.field].step}
            disabled={locked || !!error}
            format={(value) => display(draft.field, value)}
            onChange={(value) => {
              latest.current = value;
              setDraft({ ...draft, value });
              queue.current?.preview(value);
            }}
          />
          <div className="mt-2 flex flex-wrap gap-2 [&>button]:min-h-[48px] [&>button]:min-w-[48px]">
            <Button
              disabled={locked || !!error}
              onClick={() => void finish(false)}
            >
              Done
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void finish(true)}
            >
              Cancel
            </Button>
          </div>
          {stale && (
            <p role="alert">Session changed. Close and reopen this control.</p>
          )}
        </AdjustmentDialog>
      )}
    </section>
  );
}
