// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  ActionRow,
  FormField,
  FormGrid,
} from '@oxidal/design-system/components/form-layout';
import { RelativeAdjustment as TouchAdjust } from '@oxidal/design-system/components/number-field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@oxidal/design-system/components/select';
import { Caption } from '@oxidal/design-system/components/text';

import { AdjustmentDialog } from './AdjustmentDialog';
import {
  capabilities,
  type NativeAction,
  nativeCommand,
  type NativeSnapshot,
  nativeState,
  type Preset,
  publishRig,
  releaseNativeDraft,
  type RigDocument,
  rigLibrary,
} from './api';
import { ArtworkDeck } from './AssetArtwork';
import { EditQueue } from './editQueue';
import type { RigPublish } from './generated/contract';
import { friendlyError } from './lib/friendlyError';
import type { NativeDraft } from './rigDraft';
import { presetWithEffect } from './slotEffects';

const blockLabels: Record<string, string> = {
  enabled: 'Enabled',
  normalize: 'Normalise',
  inputGain: 'Input gain',
  outputGain: 'Output gain',
  mix: 'Mix',
  slimSize: 'Requested NAM size · staged',
};
function controlValue(state: NativeSnapshot | null, target: string) {
  return (
    state?.block_controls.find((p) => p.id === target)?.value ??
    state?.parameters.find((p) => p.id === target)?.normalized ??
    0.5
  );
}

type PendingSave = {
  session: string;
  revision: number;
  name: string;
  preset: Preset;
  request?: RigPublish;
};

function releaseSave(save: PendingSave | null) {
  if (save) void releaseNativeDraft(save.preset.sha256).catch(() => {});
}

/** Confirmed native state only; failed operations are refreshed, never automatically replayed. */
export function NativeEditor({
  presets,
  connected,
  open,
  onDraft,
  onSaved,
}: {
  presets: Preset[];
  connected: boolean;
  /** A preset to load as soon as the editor is ready (7.3 offline edits). */
  open?: { preset: NativeDraft['preset']; source: NativeDraft['source'] };
  /** The containing rig holds this edited file until it is saved. */
  onDraft?: (preset: NativeDraft['preset']) => void;
  onSaved?: (document: RigDocument) => void;
}) {
  const [state, setState] = useState<NativeSnapshot | null>(null);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selection, setSelection] = useState('');
  const [requestedTarget, setTarget] = useState('toneBass');
  const [controlGroup, setControlGroup] = useState('Tone');
  const editableParameters = state?.parameters.filter((p) => p.writable) ?? [];
  const target =
    state?.block_controls.some((p) => p.id === requestedTarget) ||
    editableParameters.some((p) => p.id === requestedTarget)
      ? requestedTarget
      : (editableParameters.find((p) => p.id === 'toneBass')?.id ??
        editableParameters[0]?.id ??
        '');
  const [value, setValue] = useState('0.5');
  const [name, setName] = useState(
    open ? `${open.preset.name} (edited)`.slice(0, 100) : 'My preset',
  );
  const [owner] = useState(() => crypto.randomUUID());
  const queue = useRef<EditQueue<NativeSnapshot> | null>(null);
  const loader = useRef<HTMLDetailsElement>(null);
  const alive = useRef(false);
  const [baseline, setBaseline] = useState(0.5);
  const running = useRef(false);
  const opened = useRef(false);
  const pendingSave = useRef<PendingSave | null>(null);
  useEffect(() => {
    alive.current = true;
    const pending = queue;
    return () => {
      alive.current = false;
      void pending.current?.cancel().catch(() => {});
      if (!running.current) releaseSave(pendingSave.current);
    };
  }, []);
  useEffect(() => {
    let active = true;
    void capabilities()
      .then(async (c) => {
        if (!active) return;
        setAvailable(c.native_editor);
        if (c.native_editor) {
          const s = await nativeState();
          if (active)
            setState((previous) =>
              previous?.session === s.session && previous.revision > s.revision
                ? previous
                : s,
            );
        }
      })
      .catch((e: unknown) => {
        if (active) setError(friendlyError(e, 'change the TONE3000 preset'));
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!available) return;
    let active = true;
    const timer = setInterval(() => {
      if (!running.current)
        void nativeState()
          .then((s) => {
            if (active && !running.current)
              setState((previous) =>
                previous?.session === s.session &&
                previous.revision > s.revision
                  ? previous
                  : s,
              );
          })
          .catch(() => {});
    }, 1500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [available]);
  function publish(next: NativeSnapshot, expectedSession?: string) {
    if (alive.current)
      setState((previous) =>
        previous && expectedSession && previous.session !== expectedSession
          ? previous
          : previous?.session === next.session &&
              previous.revision > next.revision
            ? previous
            : next,
      );
  }
  function fail(cause: unknown) {
    if (!alive.current) return;
    setError(friendlyError(cause, 'change the TONE3000 preset'));
    void nativeState()
      .then(publish)
      .catch(() => {
        if (alive.current) setState(null);
      });
  }
  async function saveStandalone(opening: NativeSnapshot, name: string) {
    let save = pendingSave.current;
    if (
      !save ||
      save.session !== opening.session ||
      save.revision !== opening.revision ||
      save.name !== name
    ) {
      releaseSave(save);
      pendingSave.current = null;
      const next = await nativeCommand(opening, { kind: 'stage_draft', name });
      publish(next, opening.session);
      if (!next.staged_preset)
        throw new Error('The device did not return the edited tone.');
      save = {
        session: next.session,
        revision: next.revision,
        name,
        preset: next.staged_preset,
      };
      pendingSave.current = save;
    }
    let request = save.request;
    if (!request) {
      const { native_profile } = await rigLibrary();
      const { preset } = save;
      request = presetWithEffect({
        tone: {
          preset,
          source: { kind: 'offline_native', preset: preset.sha256 },
        },
        name: preset.name,
        profile: native_profile,
      }).publish;
      if (opening.loaded)
        request.source = {
          kind: opening.owned.some((tone) => tone.id === opening.loaded)
            ? 'owned'
            : 'original',
          id: opening.loaded,
        };
      pendingSave.current = { ...save, request };
    }
    if (!alive.current) return;
    // Retry the same bundle when Save's response is lost.
    const document = await publishRig(request);
    pendingSave.current = null;
    releaseSave(save);
    if (alive.current) onSaved?.(document);
  }
  async function send(action: NativeAction) {
    if (!state || running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      if (action.kind === 'stage_draft' && !onDraft) {
        await saveStandalone(state, action.name);
        return;
      }
      const next = await nativeCommand(state, action);
      publish(next, state.session);
      if (action.kind === 'stage_draft') {
        const preset = next.staged_preset;
        if (!preset)
          throw new Error('The device did not return the edited tone.');
        if (alive.current) onDraft?.(preset);
        else void releaseNativeDraft(preset.sha256).catch(() => {});
      }
      if (action.kind === 'load' && loader.current) loader.current.open = false;
    } catch (cause) {
      fail(cause);
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
      else releaseSave(pendingSave.current);
    }
  }
  // Load the requested preset once the editor is ready (7.3).
  useEffect(() => {
    if (!open || opened.current || !state || busy) return;
    opened.current = true;
    const source = open.source;
    switch (source.kind) {
      case 'bundle':
        void send({
          kind: 'load_resource',
          revision: source.revision,
          resource: source.resource,
        });
        break;
      case 'offline_native':
        void send({ kind: 'load_draft', id: source.preset });
        break;
      case 'owned':
      case 'original':
        void send({
          kind: 'load',
          id: source.preset,
          owned: source.kind === 'owned',
        });
        break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, state, busy]);
  async function begin(controlTarget = target) {
    if (!state || running.current || state.edit) return;
    setError('');
    setBusy(true);
    running.current = true;
    const token = crypto.randomUUID();
    setTarget(controlTarget);
    const starting = controlValue(state, controlTarget);
    setValue(String(starting));
    setBaseline(starting);
    const session = state.session;
    let cursor = state;
    const ready = nativeCommand(cursor, {
      kind: 'begin',
      owner,
      token,
      target: controlTarget,
    })
      .then((next) => {
        cursor = next;
        publish(next, session);
      })
      .finally(() => {
        running.current = false;
      });
    const next = new EditQueue<NativeSnapshot>(
      owner,
      token,
      ready,
      async (edit) => {
        running.current = true;
        try {
          // A lost preview reply may leave our cursor behind the daemon. Refresh
          // before recovery cancellation; the owner/token still guard the edit.
          if (edit.phase === 'cancel') {
            const latest = await nativeState();
            if (latest.session !== session)
              throw new Error('Native session changed; reopen the editor.');
            cursor = latest;
          }
          const action: NativeAction =
            edit.phase === 'cancel'
              ? { kind: 'cancel', owner, token }
              : {
                  kind: edit.phase,
                  owner,
                  token,
                  sequence: edit.sequence,
                  value: edit.value,
                };
          cursor = await nativeCommand(cursor, action);
          return cursor;
        } finally {
          running.current = false;
        }
      },
      (next) => publish(next, session),
      fail,
    );
    queue.current = next;
    try {
      await ready;
    } catch (cause) {
      if (queue.current === next) queue.current = null;
      fail(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function finish(cancel: boolean) {
    const current = queue.current;
    if (!current) return;
    setBusy(true);
    try {
      if (cancel) await current.cancel();
      else await current.finish(Number(value));
      if (queue.current === current) queue.current = null;
    } catch (cause) {
      fail(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  if (!available)
    return <p>Playback and editing are not available in this build.</p>;
  if (!state)
    return (
      <p role={error ? 'alert' : 'status'}>
        {error || 'Loading preset editor…'}
      </p>
    );
  const parameter = state?.parameters.find((p) => p.id === target);
  const blockControl = state?.block_controls.find((p) => p.id === target);
  const selectedLane = blockControl?.lane === 'right' ? 'right' : 'left';
  const laneBlocks = state.layout?.[selectedLane] ?? [];
  const blockIndex = laneBlocks.findIndex(
    (b) => b.id === blockControl?.block_id,
  );
  function reorderBlock(direction: number) {
    const next = blockIndex + direction;
    if (blockIndex < 0 || next < 0 || next >= laneBlocks.length) return;
    const ids = laneBlocks.map((b) => b.id);
    [ids[blockIndex], ids[next]] = [ids[next]!, ids[blockIndex]!];
    void send({
      kind: 'structure',
      edit: { kind: 'reorder', lane: selectedLane, block_ids: ids },
    });
  }
  const step =
    blockControl?.step ??
    (parameter?.toggle
      ? 1
      : parameter &&
          parameter.interval >= 1 &&
          parameter.maximum > parameter.minimum
        ? parameter.interval / (parameter.maximum - parameter.minimum)
        : 0.01);
  const ours = state?.edit?.owner === owner && state.edit.target === target;
  const staged = blockControl?.staged || parameter?.staged;
  const unavailable = busy || !connected || !state;
  const libraryFile =
    state?.owned.find((p) => p.id === state.loaded)?.preset ??
    presets.find((p) => p.sha256 === state?.loaded);
  const openId =
    open &&
    (open.source.kind === 'bundle'
      ? `bundle:${open.preset.sha256}`
      : open.source.kind === 'offline_native'
        ? `draft:${open.preset.sha256}`
        : open.preset.sha256);
  const loaded = open ? state?.loaded === openId : !!libraryFile;
  const blocked = unavailable || !loaded;
  const valid =
    value.trim() !== '' &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0 &&
    Number(value) <= 1 &&
    (!(blockControl?.step === 1 || parameter?.toggle) ||
      Number(value) === 0 ||
      Number(value) === 1);
  const loadedName = open?.preset.name ?? libraryFile?.name;
  return (
    <section
      className="grid min-w-0 items-start gap-3 [&>button]:max-w-full [&>button]:justify-self-start"
      aria-label="Native preset editor"
    >
      <h3>{loadedName ?? 'Native preset editor'}</h3>
      <Caption>Silent draft · hear live adjustments on Rig.</Caption>
      {error && !ours && (
        <p
          role="alert"
          className="mb-4 min-w-0 rounded-lg border border-destructive px-3 py-2.5 wrap-anywhere text-destructive"
        >
          {error}
        </p>
      )}
      <details
        ref={loader}
        hidden={!!open}
        key={`loader:${state?.loaded ?? 'empty'}`}
        open={!loaded}
        className="border-y border-border py-1 text-sm [&>p]:mb-3 [&>p]:text-muted-foreground [&>summary]:flex [&>summary]:min-h-touch [&>summary]:cursor-pointer [&>summary]:items-center [&>summary]:justify-between [&>summary]:gap-3 [&>summary]:font-medium [&>summary]:after:text-lg [&>summary]:after:text-muted-foreground [&>summary]:after:content-['›'] open:[&>summary]:after:content-['−']"
        data-testid="native-preset-loader"
      >
        <summary>{loaded ? 'Change preset' : 'Choose a preset'}</summary>
        <FormGrid>
          <FormField>
            Preset to load
            <Select
              value={selection || '__choose__'}
              disabled={unavailable || !!state?.edit}
              onValueChange={(value) =>
                setSelection(value === '__choose__' ? '' : value)
              }
            >
              <SelectTrigger aria-label="Preset to load">
                <SelectValue placeholder="Choose a preset" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__choose__">Choose a preset</SelectItem>
                <SelectGroup>
                  <SelectLabel>Originals</SelectLabel>
                  {presets.map((p) => (
                    <SelectItem key={p.sha256} value={`original:${p.sha256}`}>
                      {p.name} · original
                    </SelectItem>
                  ))}
                </SelectGroup>
                <SelectGroup>
                  <SelectLabel>Owned copies</SelectLabel>
                  {state?.owned.map((p) => (
                    <SelectItem key={p.id} value={`owned:${p.id}`}>
                      {p.preset.name} · owned
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </FormField>
          <Button
            disabled={unavailable || !selection || !!state?.edit}
            onClick={() => {
              const [kind, id] = selection.split(':');
              if (id) void send({ kind: 'load', id, owned: kind === 'owned' });
            }}
          >
            Load draft
          </Button>
        </FormGrid>
      </details>
      <Caption role="status">
        {busy
          ? 'Applying native operation…'
          : loaded
            ? `Native preset ready${state.dirty ? ' · Unsaved tone changes' : ''}`
            : 'No native preset loaded'}
      </Caption>
      {loaded && state && (
        <ActionRow role="group" aria-label="Draft control groups">
          {['Tone', 'Gate', 'Stereo', 'Pitch'].map((group) => (
            <Button
              key={group}
              variant="ghost"
              aria-pressed={controlGroup === group}
              disabled={blocked || !!state.edit}
              onClick={() => setControlGroup(group)}
            >
              {group}
            </Button>
          ))}
        </ActionRow>
      )}
      {loaded && state && (
        <div
          className="native-parameter-grid grid grid-cols-[repeat(auto-fit,minmax(125px,1fr))] gap-2 [&>button]:min-h-[88px] [&>button]:min-w-0 [&>button]:justify-between [&>button]:whitespace-normal [&>button>span]:text-sm [&>button>strong]:font-mono [&>button>strong]:text-lg"
          role="group"
          aria-label="Draft tone controls"
        >
          {editableParameters
            .filter((p) => {
              if (!p.tone) return false;
              if (p.id.startsWith('gate')) return controlGroup === 'Gate';
              if (p.id.startsWith('pitch')) return controlGroup === 'Pitch';
              if (
                p.id.startsWith('spread') ||
                p.id.startsWith('align') ||
                p.id.startsWith('chain') ||
                p.id === 'outputBalance'
              )
                return controlGroup === 'Stereo';
              return controlGroup === 'Tone';
            })
            .map((p) => (
              <button
                key={p.id}
                type="button"
                className="flex h-auto flex-col items-start gap-1 rounded-md border border-border bg-card p-2.5 text-left text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-45 [&>*]:max-w-full [&>*]:wrap-anywhere"
                aria-label={`Adjust draft ${p.label}`}
                aria-haspopup="dialog"
                disabled={blocked || !!state.edit}
                onClick={() => void begin(p.id)}
              >
                <span>{p.label}</span>
                <strong>
                  {p.toggle ? (p.normalized ? 'On' : 'Off') : p.display}
                </strong>
              </button>
            ))}
        </div>
      )}
      {loaded &&
        state?.loaded &&
        (!open ||
          open.source.kind === 'original' ||
          open.source.kind === 'owned') && (
          <ArtworkDeck
            key={state.loaded}
            id={state.loaded}
            owned={state.owned.some((p) => p.id === state.loaded)}
          />
        )}
      <details
        className="border-y border-border py-1 text-sm [&>p]:mb-3 [&>p]:text-muted-foreground [&>summary]:flex [&>summary]:min-h-touch [&>summary]:cursor-pointer [&>summary]:items-center [&>summary]:justify-between [&>summary]:gap-3 [&>summary]:font-medium [&>summary]:after:text-lg [&>summary]:after:text-muted-foreground [&>summary]:after:content-['›'] open:[&>summary]:after:content-['−']"
        data-testid="native-control-browser"
        hidden={!loaded}
      >
        <summary>All controls &amp; block selection</summary>
        <FormGrid>
          <FormField>
            Native control
            <Select
              value={target}
              disabled={blocked || !!state?.edit}
              onValueChange={(selected) => {
                setTarget(selected);
                setValue(String(controlValue(state, selected)));
              }}
            >
              <SelectTrigger aria-label="Native control">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[
                  { label: 'Tone', tone: true },
                  { label: 'Device processing', tone: false },
                ].map((group) => (
                  <SelectGroup key={group.label}>
                    <SelectLabel>{group.label}</SelectLabel>
                    {editableParameters
                      .filter((p) => p.tone === group.tone)
                      .map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.label}
                          {!p.tone ? ' · device' : ''}
                          {p.staged ? ' · staged' : ''}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                ))}
                <SelectGroup>
                  <SelectLabel>Tone blocks</SelectLabel>
                  {state?.block_controls.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} · {p.lane} · {blockLabels[p.parameter]}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </FormField>
          <button
            type="button"
            className="flex h-auto flex-col items-start gap-1 rounded-md border border-border bg-card p-2.5 text-left text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-45 [&>*]:max-w-full [&>*]:wrap-anywhere"
            aria-label="Adjust native value"
            aria-haspopup="dialog"
            disabled={blocked || !state?.loaded || !target || !!state.edit}
            onClick={() => void begin()}
          >
            <span>
              {blockControl
                ? `${blockControl.name} · ${blockLabels[blockControl.parameter]}`
                : (parameter?.label ?? target)}
            </span>
            <strong>
              {blockControl
                ? blockControl.step === 1
                  ? blockControl.value
                    ? 'On'
                    : 'Off'
                  : `${Math.round(blockControl.value * 100)}%`
                : (parameter?.display ?? '—')}
            </strong>
            <span className="sr-only" data-testid="native-readback">
              Confirmed value: {blockControl?.value ?? parameter?.value ?? '—'}{' '}
              · normalized {blockControl?.value ?? parameter?.normalized ?? '—'}
            </span>
          </button>
        </FormGrid>
      </details>
      {ours && (
        <AdjustmentDialog
          title={
            blockControl
              ? `${blockControl.name} · ${blockLabels[blockControl.parameter]}`
              : (parameter?.label ?? target)
          }
          onCancel={() => {
            if (!blocked) void finish(true);
          }}
        >
          <Caption>
            {staged
              ? 'Applied on Done · no preview during adjustment.'
              : 'Previewing this draft · Done keeps the change.'}
          </Caption>
          {error && (
            <p
              role="alert"
              className="mb-4 min-w-0 rounded-lg border border-destructive px-3 py-2.5 wrap-anywhere text-destructive"
            >
              {error}
            </p>
          )}
          <div className="col-span-full">
            <TouchAdjust
              key={`${state.session}:${target}`}
              label="native value"
              value={valid ? Number(value) : NaN}
              baseline={baseline}
              min={0}
              max={1}
              step={step}
              disabled={blocked}
              format={(v) =>
                blockControl?.step === 1 || parameter?.toggle
                  ? v === 1
                    ? 'On'
                    : 'Off'
                  : `${Number((v * 100).toFixed(2))}% of range`
              }
              onChange={(v) => {
                setValue(String(v));
                if (!staged) queue.current?.preview(v);
              }}
            />
          </div>
          <details className="[&_[data-slot=form-field]]:mb-2 [&>summary]:flex [&>summary]:items-center [&>summary]:text-base">
            <summary className="min-h-touch">Enter value</summary>
            <FormField>
              Normalized value (0–1)
              <input
                type="number"
                min="0"
                max="1"
                step={step}
                value={value}
                disabled={blocked || !ours}
                onChange={(e) => {
                  const next = e.target.value;
                  setValue(next);
                  if (
                    !staged &&
                    next.trim() !== '' &&
                    Number.isFinite(Number(next)) &&
                    Number(next) >= 0 &&
                    Number(next) <= 1 &&
                    (!(blockControl?.step === 1 || parameter?.toggle) ||
                      Number(next) === 0 ||
                      Number(next) === 1)
                  )
                    queue.current?.preview(Number(next));
                }}
              />
            </FormField>
          </details>
          <div className="mt-2 flex flex-wrap gap-2 [&>button]:min-h-[48px] [&>button]:min-w-[48px]">
            <Button
              disabled={blocked || !ours || !valid}
              onClick={() => void finish(false)}
            >
              Done
            </Button>
            <Button
              variant="outline"
              disabled={blocked || !ours}
              onClick={() => void finish(true)}
            >
              Cancel
            </Button>
          </div>
        </AdjustmentDialog>
      )}
      <div
        className="mt-2 flex flex-wrap gap-2 [&>button]:min-h-[48px] [&>button]:min-w-[48px]"
        aria-label="Draft history"
      >
        <Button
          variant="secondary"
          disabled={blocked || !!state?.edit || !state?.can_undo}
          onClick={() => void send({ kind: 'undo' })}
        >
          Undo
        </Button>
        <Button
          variant="secondary"
          disabled={blocked || !!state?.edit || !state?.can_redo}
          onClick={() => void send({ kind: 'redo' })}
        >
          Redo
        </Button>
        {blockControl && (
          <Button
            variant="outline"
            disabled={blocked || !!state?.edit}
            onClick={() =>
              void send({
                kind: 'remove_block',
                block_id: blockControl.block_id,
              })
            }
          >
            Remove selected block
          </Button>
        )}
      </div>

      {loaded && state.layout && (
        <details>
          <summary>Draft structure</summary>
          <div
            className="mt-2 flex flex-wrap gap-2 [&>button]:min-h-[48px] [&>button]:min-w-[48px]"
            role="group"
            aria-label="Draft structure"
          >
            <Button
              variant="secondary"
              disabled={blocked || !!state.edit}
              onClick={() =>
                void send({
                  kind: 'structure',
                  edit: { kind: 'stereo', enabled: !state.layout?.stereo },
                })
              }
            >
              {state.layout.stereo ? 'Use mono chain' : 'Use stereo chains'}
            </Button>
            {blockControl && blockIndex >= 0 && (
              <>
                <Button
                  variant="secondary"
                  disabled={blocked || !!state.edit || blockIndex === 0}
                  onClick={() => reorderBlock(-1)}
                >
                  Earlier
                </Button>
                <Button
                  variant="secondary"
                  disabled={
                    blocked ||
                    !!state.edit ||
                    blockIndex === laneBlocks.length - 1
                  }
                  onClick={() => reorderBlock(1)}
                >
                  Later
                </Button>
                <Button
                  variant="secondary"
                  disabled={blocked || !!state.edit}
                  onClick={() =>
                    void send({
                      kind: 'structure',
                      edit: {
                        kind: 'duplicate',
                        block_id: blockControl.block_id,
                        lane: selectedLane,
                        index: blockIndex + 1,
                      },
                    })
                  }
                >
                  Duplicate block
                </Button>
                {state.layout.stereo && (
                  <Button
                    variant="secondary"
                    disabled={blocked || !!state.edit}
                    onClick={() =>
                      void send({
                        kind: 'structure',
                        edit: {
                          kind: 'move',
                          block_id: blockControl.block_id,
                          lane: selectedLane === 'left' ? 'right' : 'left',
                          index: 0,
                        },
                      })
                    }
                  >
                    Move to {selectedLane === 'left' ? 'right' : 'left'} chain
                  </Button>
                )}
              </>
            )}
          </div>
        </details>
      )}

      {state?.edit && (
        <p>
          {ours ? 'Your edit is active.' : 'Another client is editing.'}{' '}
          Abandoned edits roll back after 30 seconds.
        </p>
      )}
      <details className="border-y border-border py-1 text-sm [&>p]:mb-3 [&>p]:text-muted-foreground [&>summary]:flex [&>summary]:min-h-touch [&>summary]:cursor-pointer [&>summary]:items-center [&>summary]:justify-between [&>summary]:gap-3 [&>summary]:font-medium [&>summary]:after:text-lg [&>summary]:after:text-muted-foreground [&>summary]:after:content-['›'] open:[&>summary]:after:content-['−']">
        <summary>Draft &amp; processing help</summary>
        <p>Play the saved rig to hear your offline edits.</p>
        <p>
          Undo/redo belongs to this draft; loading or saving starts new history.
          Calibration and oversampling are session settings, excluded from saved
          tones.
        </p>
      </details>
      <FormGrid>
        {!onDraft && (
          <FormField>
            Preset name
            <input
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={blocked || !!state?.edit}
            />
          </FormField>
        )}
        <Button
          disabled={
            blocked ||
            !state?.loaded ||
            !!state.edit ||
            !name.trim() ||
            (!!onDraft && !state.dirty)
          }
          onClick={() => void send({ kind: 'stage_draft', name })}
        >
          {onDraft ? 'Apply to draft' : 'Save as Oxidal preset'}
        </Button>
      </FormGrid>
      <Caption>Originals stay unchanged.</Caption>
    </section>
  );
}
