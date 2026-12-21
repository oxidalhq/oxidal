// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { DialogFooter } from '@oxidal/design-system/components/dialog';
import { FormField } from '@oxidal/design-system/components/form-layout';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@oxidal/design-system/components/select';
import { Caption } from '@oxidal/design-system/components/text';

import { AdjustmentDialog } from '../../../AdjustmentDialog';
import {
  downloadVoice,
  type ModelDownloadProgress,
  modelDownloadProgress,
  tone3000Models,
  tone3000Tone,
  toneImage,
} from '../../../api';
import { type FactoryRole, factoryRoles } from '../../../factoryRecipes';
import { factoryVoices, isFactoryVoice } from '../../../factoryVoices';
import type { Model, RigNativeSource } from '../../../generated/contract';
import {
  DeviceError,
  errorDetails,
  friendlyError,
} from '../../../lib/friendlyError';
import {
  type MissingTone,
  missingTones,
  roleLabel,
  type SoundItem,
} from './oxidalSounds.model';
import { ToneLink } from './ToneLink';
import type { OxidalSounds } from './useOxidalSounds';

type Capture = { tone: number; model?: number };
type Info =
  | {
      state: 'ok';
      title: string;
      creator: string;
      url: string;
      size: string;
      model: number;
      modelName: string;
      image: boolean;
    }
  | { state: 'removed' }
  | { state: 'error'; message: string; detail: string };

/** What went wrong in the device's or browser's own words, with the HTTP
 * status and error kind when the device sent them. */
function technical(cause: unknown): string {
  const text = errorDetails(cause);
  return cause instanceof DeviceError
    ? `HTTP ${cause.status} · ${cause.code} · ${text}`
    : text;
}

const removedError = (cause: unknown) =>
  cause instanceof DeviceError &&
  (cause.code === 'not_found' || cause.status === 404);

/** One tone as TONE3000 presents it to the signed-in account: title, creator,
 * file size and the model to download; or that it was removed. A voice that
 * names no model gets the tone's first model. Read-only: nothing downloads. */
async function describeTone(
  capture: Capture,
  signal: AbortSignal,
  format: 'nam' | 'ir' = 'nam',
): Promise<Info> {
  try {
    const tone = await tone3000Tone(capture.tone, signal);
    let found: { id: number; name: string; size?: string | null } | undefined;
    for (let page = 1; page <= 100 && !found; page++) {
      const models = await tone3000Models(capture.tone, page, signal, format);
      found =
        capture.model === undefined
          ? models.data[0]
          : models.data.find((m) => m.id === capture.model);
      if (!models.total_pages || page >= models.total_pages) break;
    }
    if (!found) return { state: 'removed' };
    return {
      state: 'ok',
      title: tone.title,
      creator: tone.user.display_name || tone.user.username,
      url: tone.url,
      size: found.size ?? '',
      model: found.id,
      modelName: found.name,
      image: !!tone.images?.length,
    };
  } catch (cause) {
    if (removedError(cause)) return { state: 'removed' };
    return {
      state: 'error',
      message: friendlyError(cause, 'read TONE3000'),
      detail: technical(cause),
    };
  }
}

const formatOf = (role: FactoryRole): 'nam' | 'ir' =>
  isFactoryVoice(role) && factoryVoices[role].kind === 'ir' ? 'ir' : 'nam';

type Phase =
  | { name: 'pick' }
  | { name: 'build' }
  | { name: 'done'; revision: string; error?: string }
  | { name: 'starting'; revision: string }
  | { name: 'fail'; message: string }
  | { name: 'models'; role: FactoryRole; tone: number }
  | { name: 'alt'; role: FactoryRole };

/** Where one tone's download stands in this dialog. */
type Row =
  | { state: 'working' }
  | { state: 'done' }
  | { state: 'failed'; message: string; detail: string; removed: boolean };

/**
 * Get tones: every tone a sound still needs, one row each, with what it is
 * for, a link to its TONE3000 page, its model and size. Each tone downloads on
 * its own, so one that fails never blocks the others; Download all runs the
 * rest in turn. A tone already downloaded in Tones and IRs is added without
 * asking TONE3000. Once every tone is here the sound is saved, then Play.
 * @see docs/factory-collection.md
 */
export function GetTonesDialog({
  item,
  unit,
  onClose,
}: {
  item: SoundItem;
  unit: OxidalSounds;
  onClose: () => void;
}) {
  const [initial] = useState<MissingTone[]>(() =>
    missingTones(item, unit.facts),
  );
  const [overrides, setOverrides] = useState<
    Partial<Record<FactoryRole, Capture>>
  >({});
  const [infos, setInfos] = useState<Record<string, Info>>({});
  const [rows, setRows] = useState<Partial<Record<FactoryRole, Row>>>({});
  const [phase, setPhase] = useState<Phase>({ name: 'pick' });
  const [attempt, setAttempt] = useState(0);
  const [download, setDownload] = useState<ModelDownloadProgress | null>(null);
  const chosen = useRef<Partial<Record<FactoryRole, RigNativeSource>>>({});
  const closed = useRef(false);
  const total = new Set(item.recipe ? factoryRoles(item.recipe) : []).size;
  const captureOf = (tone: MissingTone): Capture | null =>
    tone.named
      ? (overrides[tone.role] ?? { tone: tone.tone, model: tone.model })
      : null;
  const keyOf = (c: Capture) => `${c.tone}:${c.model ?? ''}`;
  /** The model already on this unit for a tone, unless another was chosen. */
  const keptOf = (tone: MissingTone) =>
    tone.named && !overrides[tone.role] ? tone.kept : undefined;

  const describedKeys = initial
    .map(captureOf)
    .concat(
      phase.name === 'alt' && isFactoryVoice(phase.role)
        ? factoryVoices[phase.role].captures.slice(1)
        : [],
    )
    .flatMap((c) => (c ? [c] : []));
  const formats = new Map(
    initial.flatMap((t) => {
      const c = captureOf(t);
      return c ? [[keyOf(c), formatOf(t.role)] as const] : [];
    }),
  );
  const wanted = JSON.stringify(
    describedKeys.map((c) => [keyOf(c), formats.get(keyOf(c)) ?? 'nam']),
  );
  // One tone at a time: the unit passes TONE3000 requests on in turn.
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      for (const [capture, format] of JSON.parse(wanted) as [
        string,
        'nam' | 'ir',
      ][]) {
        if (controller.signal.aborted) return;
        const [tone, model] = capture.split(':');
        const info = await describeTone(
          { tone: Number(tone), model: model ? Number(model) : undefined },
          controller.signal,
          format,
        );
        if (!controller.signal.aborted)
          setInfos((current) => ({ ...current, [capture]: info }));
      }
    })();
    return () => controller.abort();
  }, [wanted, attempt]);
  useEffect(() => {
    // Set again on mount: StrictMode runs this cleanup once before the real
    // mount, which would otherwise leave every download ignored.
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  const named = initial.filter(
    (t): t is Extract<MissingTone, { named: true }> => t.named,
  );
  const unbound = initial.filter(
    (t) => !t.named && !unit.facts.bindings[t.role],
  );
  const working = named.some((t) => rows[t.role]?.state === 'working');
  const left = named.filter((t) => rows[t.role]?.state !== 'done');
  /** The model to fetch: the one already here, the sound's own, or the one
   * TONE3000 offers for the tone. Undefined until it is known. */
  function modelOf(tone: MissingTone): number | undefined {
    const capture = captureOf(tone);
    if (!capture) return undefined;
    const info = infos[keyOf(capture)];
    return (
      keptOf(tone) ??
      capture.model ??
      (info?.state === 'ok' ? info.model : undefined)
    );
  }
  function titleOf(tone: MissingTone) {
    const capture = captureOf(tone);
    const info = capture ? infos[keyOf(capture)] : undefined;
    return info?.state === 'ok' ? info.title : roleLabel(tone.role);
  }
  const removedOf = (tone: MissingTone) => {
    const capture = captureOf(tone);
    return (
      keptOf(tone) === undefined &&
      !!capture &&
      infos[keyOf(capture)]?.state === 'removed'
    );
  };

  const activeTone = named.find((tone) => rows[tone.role]?.state === 'working');
  const activeModel = activeTone ? modelOf(activeTone) : undefined;
  useEffect(() => {
    if (!activeTone || activeModel === undefined) {
      setDownload(null);
      return;
    }
    const controller = new AbortController();
    const poll = () => {
      void modelDownloadProgress(controller.signal).then(
        (next) => {
          if (
            next?.tone_id === activeTone.tone &&
            next.model_id === activeModel
          )
            setDownload(next);
        },
        () => {},
      );
    };
    poll();
    const timer = window.setInterval(poll, 250);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [activeModel, activeTone]);

  /** Fetch one tone and turn it into a capture. Resolves to whether it worked. */
  async function addOne(tone: MissingTone): Promise<boolean> {
    const capture = captureOf(tone);
    const model = modelOf(tone);
    if (!capture || model === undefined) return false;
    unit.setFailure(item.key, null);
    setRows((r) => ({ ...r, [tone.role]: { state: 'working' } }));
    try {
      const ready = await downloadVoice(
        capture.tone,
        model,
        titleOf(tone).slice(0, 120),
      );
      chosen.current[tone.role] = ready.capture.source;
      unit.bind(tone.role, ready.capture.source);
      setRows((r) => ({ ...r, [tone.role]: { state: 'done' } }));
      return true;
    } catch (cause) {
      const removed =
        keptOf(tone) === undefined &&
        (await describeTone(capture, new AbortController().signal)).state ===
          'removed';
      setRows((r) => ({
        ...r,
        [tone.role]: {
          state: 'failed',
          removed,
          message: removed
            ? `"${titleOf(tone)}" was removed from TONE3000.`
            : friendlyError(cause, `download ${titleOf(tone)}`),
          detail: technical(cause),
        },
      }));
      return false;
    }
  }

  /** Save the sound once every tone it needs is on this unit. */
  async function finish() {
    if (closed.current) return;
    setPhase({ name: 'build' });
    try {
      const revision = await unit.build(item, [], chosen.current);
      if (revision) setPhase({ name: 'done', revision });
      else onClose();
    } catch (cause) {
      setPhase({
        name: 'fail',
        message: friendlyError(cause, `save ${item.name}`),
      });
    }
  }

  async function addAndMaybeFinish(tones: MissingTone[]) {
    let ok = true;
    for (const tone of tones) {
      if (closed.current) return;
      ok = (await addOne(tone)) && ok;
    }
    const remaining = named.filter(
      (t) =>
        !tones.includes(t) &&
        rows[t.role]?.state !== 'done' &&
        !chosen.current[t.role],
    );
    if (ok && !remaining.length && !unbound.length) await finish();
  }

  const readable = (tone: MissingTone) => modelOf(tone) !== undefined;
  const allReady =
    left.length > 0 &&
    left.every((t) => readable(t) && !removedOf(t)) &&
    !unbound.length;
  const failedReads = named.flatMap((t) => {
    const c = captureOf(t);
    const info = c ? infos[keyOf(c)] : undefined;
    return info?.state === 'error' && keptOf(t) === undefined
      ? [{ role: t.role, ...info }]
      : [];
  });

  const title = `Get tones for ${item.name}`;
  return (
    <AdjustmentDialog
      title={title}
      onCancel={() => {
        if (!working && phase.name !== 'build' && phase.name !== 'starting')
          onClose();
      }}
    >
      <div className="oxidal-tones grid min-w-0 items-start gap-3 [&>button]:max-w-full [&>button]:justify-self-start">
        {phase.name === 'pick' && (
          <>
            <p>
              Each tone downloads from your TONE3000 account to this unit, one
              at a time. A tone already downloaded in Tones and IRs is added
              without downloading it again.
            </p>
            <ul className="grid list-none gap-2 p-0">
              {initial.map((tone) => {
                const capture = captureOf(tone);
                const info = capture ? infos[keyOf(capture)] : undefined;
                const row = rows[tone.role];
                const kept = keptOf(tone);
                const removed = removedOf(tone);
                return (
                  <li
                    key={tone.role}
                    className="group flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border py-2 last:border-0"
                    data-state={row?.state ?? (kept ? 'kept' : 'needed')}
                  >
                    {capture ? (
                      <>
                        {info?.state === 'ok' && info.image && (
                          <img
                            src={toneImage(capture.tone)}
                            alt=""
                            className="size-16 shrink-0 rounded-md border border-border object-cover"
                          />
                        )}
                        <div className="grid min-w-0 gap-0.5">
                          <Caption as="span">
                            For: {roleLabel(tone.role)}
                          </Caption>
                          {capture.model === undefined && (
                            <Caption>
                              {kept !== undefined
                                ? 'A downloaded model was selected.'
                                : 'The first available model was selected.'}{' '}
                              Choose a model to match the intended sound.
                            </Caption>
                          )}
                          {row?.state === 'working' && (
                            <ToneDownloadProgress progress={download} />
                          )}
                          <span>
                            <ToneLink
                              tone={capture.tone}
                              url={info?.state === 'ok' ? info.url : undefined}
                            >
                              {info?.state === 'ok'
                                ? info.title
                                : `TONE3000 tone ${capture.tone}`}
                            </ToneLink>
                            {info?.state === 'ok' && ` · by ${info.creator}`}
                          </span>
                          <Caption as="span">
                            {info?.state === 'ok'
                              ? `Model: ${info.modelName} (${info.model})${info.size ? ` · ${info.size}` : ''}`
                              : kept !== undefined
                                ? `Model ${kept}`
                                : capture.model !== undefined
                                  ? `Model ${capture.model}`
                                  : 'First model of the tone'}
                          </Caption>
                          <Caption
                            as="span"
                            className="group-data-[state=done]:font-semibold group-data-[state=failed]:text-danger-ink"
                            role={
                              row?.state === 'failed' ||
                              (info?.state === 'error' && kept === undefined)
                                ? 'alert'
                                : undefined
                            }
                          >
                            {row?.state === 'done'
                              ? '✓ On this unit'
                              : row?.state === 'working'
                                ? kept !== undefined
                                  ? 'Adding…'
                                  : 'Downloading…'
                                : row?.state === 'failed'
                                  ? row.message
                                  : kept !== undefined
                                    ? 'Already downloaded in Tones and IRs'
                                    : removed
                                      ? 'Removed from TONE3000'
                                      : info?.state === 'error'
                                        ? info.message
                                        : !info && modelOf(tone) === undefined
                                          ? 'Reading TONE3000…'
                                          : ''}
                          </Caption>
                          {row?.state === 'failed' && (
                            <details>
                              <Caption as="summary">Details</Caption>
                              <Caption as="code">{row.detail}</Caption>
                            </details>
                          )}
                          {row?.state !== 'failed' &&
                            info?.state === 'error' &&
                            kept === undefined && (
                              <details>
                                <Caption as="summary">Details</Caption>
                                <Caption as="code">{info.detail}</Caption>
                              </details>
                            )}
                        </div>
                        {row?.state !== 'done' && (
                          <Button
                            variant="ghost"
                            disabled={working}
                            onClick={() =>
                              setPhase({
                                name: 'models',
                                role: tone.role,
                                tone: capture.tone,
                              })
                            }
                          >
                            Choose model…
                          </Button>
                        )}
                        {row?.state !== 'done' &&
                          (removed ||
                          (row?.state === 'failed' && row.removed) ? (
                            <Button
                              variant="outline"
                              onClick={() =>
                                setPhase({ name: 'alt', role: tone.role })
                              }
                            >
                              Choose another tone…
                            </Button>
                          ) : (
                            <Button
                              variant="outline"
                              aria-label={`${kept !== undefined ? 'Add' : 'Download'}: ${roleLabel(tone.role)}`}
                              disabled={
                                unit.busy ||
                                working ||
                                modelOf(tone) === undefined
                              }
                              onClick={() => void addAndMaybeFinish([tone])}
                            >
                              {row?.state === 'failed'
                                ? 'Try again'
                                : kept !== undefined
                                  ? 'Add'
                                  : 'Download'}
                            </Button>
                          ))}
                      </>
                    ) : (
                      <FormField>
                        <span>
                          {roleLabel(tone.role)}: one of your saved tones
                        </span>
                        <Select
                          value={unit.facts.bindings[tone.role]?.preset.sha256}
                          onValueChange={(value) => {
                            const source = unit.sources.find(
                              (s) => s.preset.sha256 === value,
                            );
                            if (source) unit.bind(tone.role, source);
                          }}
                        >
                          <SelectTrigger aria-label={`${tone.role} tone`}>
                            <SelectValue placeholder="Choose a saved tone…" />
                          </SelectTrigger>
                          <SelectContent>
                            {unit.sources.map((s) => (
                              <SelectItem
                                key={s.preset.sha256}
                                value={s.preset.sha256}
                              >
                                {s.preset.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </FormField>
                    )}
                  </li>
                );
              })}
            </ul>
            <Caption>
              On this unit: {total - left.length - unbound.length} of {total}
            </Caption>
            {unit.sources.length === 0 && unbound.length > 0 && (
              <Caption>
                No saved tones yet. Download or import one in Tones and IRs
                first.
              </Caption>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={working} onClick={onClose}>
                {named.some((t) => rows[t.role]?.state === 'done')
                  ? 'Close'
                  : 'Cancel'}
              </Button>
              {failedReads.length > 0 && (
                <Button
                  variant="outline"
                  disabled={working}
                  onClick={() => setAttempt((n) => n + 1)}
                >
                  Read again
                </Button>
              )}
              {left.length > 0 ? (
                <Button
                  disabled={unit.busy || working || !allReady}
                  onClick={() => void addAndMaybeFinish(left)}
                >
                  {left.length === 1 ? 'Download' : 'Download all'}
                </Button>
              ) : (
                <Button
                  disabled={unit.busy || working || unbound.length > 0}
                  onClick={() => void finish()}
                >
                  Save the sound
                </Button>
              )}
            </DialogFooter>
          </>
        )}
        {phase.name === 'build' && (
          <>
            <p role="status">
              {unit.progress
                ? `${unit.progress.label} · Step ${unit.progress.current + 1} of ${unit.progress.steps.length} · ${unit.progress.steps[unit.progress.current]}`
                : 'Saving the preset …'}
            </p>
            <progress aria-label="Progress" />
          </>
        )}
        {phase.name === 'done' && (
          <>
            <p role="status">
              <strong>Ready.</strong> All tones are on this unit and the preset
              is ready.
            </p>
            {phase.error && <p role="alert">{phase.error}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
              <Button
                disabled={unit.busy || !unit.connected}
                onClick={async () => {
                  setPhase({ name: 'starting', revision: phase.revision });
                  const error = await unit.play(item, phase.revision);
                  if (closed.current) return;
                  if (error) setPhase({ ...phase, error });
                  else onClose();
                }}
              >
                {phase.error ? 'Retry Play' : 'Play'}
              </Button>
            </DialogFooter>
          </>
        )}
        {phase.name === 'starting' && (
          <p role="status">Starting {item.name}…</p>
        )}
        {phase.name === 'fail' && (
          <>
            <p role="alert">
              <strong>Failed:</strong> {phase.message}
            </p>
            <Caption>
              The tones stay on this unit; only saving the sound failed.
            </Caption>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
              <Button onClick={() => void finish()}>Try again</Button>
            </DialogFooter>
          </>
        )}
        {phase.name === 'models' && (
          <ToneModelChoices
            tone={phase.tone}
            format={formatOf(phase.role)}
            onBack={() => setPhase({ name: 'pick' })}
            onChoose={(model) => {
              setOverrides((previous) => ({
                ...previous,
                [phase.role]: { tone: phase.tone, model },
              }));
              setPhase({ name: 'pick' });
            }}
          />
        )}
        {phase.name === 'alt' && (
          <>
            <Caption>
              From your TONE3000 account and this unit. Pick one with a similar
              sound.
            </Caption>
            <ul className="grid list-none gap-2 p-0">
              {isFactoryVoice(phase.role) &&
                factoryVoices[phase.role].captures.slice(1).map((capture) => {
                  const info = infos[keyOf(capture)];
                  return (
                    <li
                      key={keyOf(capture)}
                      className="group flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border py-2 last:border-0"
                    >
                      <span>
                        {info?.state === 'ok'
                          ? `${info.title} · ${info.size}`
                          : info?.state === 'removed'
                            ? 'Removed from TONE3000'
                            : 'Reading…'}
                      </span>
                      <Button
                        variant="outline"
                        disabled={info?.state !== 'ok'}
                        onClick={() => {
                          setOverrides((o) => ({
                            ...o,
                            [phase.role]: capture,
                          }));
                          setPhase({ name: 'pick' });
                        }}
                      >
                        Use this tone
                      </Button>
                    </li>
                  );
                })}
            </ul>
            <FormField>
              <span>Or one of your saved tones</span>
              <Select
                onValueChange={(value) => {
                  const source = unit.sources.find(
                    (s) => s.preset.sha256 === value,
                  );
                  if (source) {
                    unit.bind(phase.role, source);
                    setPhase({ name: 'pick' });
                  }
                }}
              >
                <SelectTrigger aria-label="Saved tone">
                  <SelectValue placeholder="Choose a saved tone…" />
                </SelectTrigger>
                <SelectContent>
                  {unit.sources.map((s) => (
                    <SelectItem key={s.preset.sha256} value={s.preset.sha256}>
                      {s.preset.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
              <Button
                variant="outline"
                onClick={() => setPhase({ name: 'pick' })}
              >
                Back
              </Button>
            </DialogFooter>
          </>
        )}
      </div>
    </AdjustmentDialog>
  );
}

function ToneModelChoices({
  tone,
  format,
  onBack,
  onChoose,
}: {
  tone: number;
  format: 'nam' | 'ir';
  onBack: () => void;
  onChoose: (model: number) => void;
}) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{
    page: number;
    models: Model[];
    total: number;
  }>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void tone3000Models(tone, page, controller.signal, format).then(
      (data) => {
        if (!controller.signal.aborted) {
          setResult({
            page,
            models: data.data,
            total: data.total_pages ?? page,
          });
          setError('');
        }
      },
      (cause) => {
        if (!controller.signal.aborted)
          setError(friendlyError(cause, 'read models'));
      },
    );
    return () => controller.abort();
  }, [tone, page, format]);
  return (
    <div className="grid gap-3">
      <Caption>
        Choose the capture that matches the sound. Model names come from
        TONE3000.
      </Caption>
      {error && <p role="alert">{error}</p>}
      {result?.page !== page && !error && <p role="status">Reading models…</p>}
      <ul className="grid max-h-80 list-none gap-1 overflow-y-auto p-0">
        {result?.page === page &&
          result.models.map((model) => (
            <li key={model.id}>
              <Button
                variant="ghost"
                className="h-auto min-h-touch w-full justify-start whitespace-normal"
                onClick={() => onChoose(model.id)}
              >
                {model.name}
              </Button>
            </li>
          ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button
          variant="outline"
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
        >
          Previous page
        </Button>
        <Button
          variant="outline"
          disabled={!result || result.page !== page || page >= result.total}
          onClick={() => setPage(page + 1)}
        >
          Next page
        </Button>
        <Caption>Page {page}</Caption>
      </div>
    </div>
  );
}

function bytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`;
  return `${(value / 1024 / 1024).toFixed(1)} MiB`;
}

function ToneDownloadProgress({
  progress,
}: {
  progress: ModelDownloadProgress | null;
}) {
  const total = progress?.total_bytes;
  const exact =
    progress?.phase === 'downloading' &&
    total !== null &&
    total !== undefined &&
    total > 0;
  const percent = exact
    ? Math.min(100, Math.round((progress.downloaded_bytes / total) * 100))
    : null;
  const label =
    progress?.phase === 'saving'
      ? 'Saving capture…'
      : percent !== null && progress && total
        ? `${percent}% · ${bytes(progress.downloaded_bytes)} of ${bytes(total)}`
        : 'Starting download…';
  return (
    <span className="grid gap-1" role="status">
      <progress
        aria-label="Tone download progress"
        className="h-1.5 w-full accent-brand"
        {...(exact && progress?.total_bytes
          ? { max: progress.total_bytes, value: progress.downloaded_bytes }
          : {})}
      />
      <Caption as="span">{label}</Caption>
    </span>
  );
}
