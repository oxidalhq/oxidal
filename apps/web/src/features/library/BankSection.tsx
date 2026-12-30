// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { useConfirm } from '@oxidal/design-system/components/confirm';
import { Caption } from '@oxidal/design-system/components/text';
import {
  BankPlanning,
  EstimateNotice,
} from '@oxidal/design-system/patterns/bank-planning';
import { BankTools } from '@oxidal/design-system/patterns/bank-tools';
import {
  type BankAction,
  GaplessManager,
} from '@oxidal/design-system/patterns/gapless-manager';
import { StageBank } from '@oxidal/design-system/patterns/stage-bank';

import {
  monitoring,
  type RigAudioState,
  rigAudioState,
  rigDocument,
  type RigPage,
  setOrder,
} from '../../api';
import { BankLevels } from '../../BankLevels';
import { useBankLoading } from '../../lib/bankLoadingFeed';
import { friendlyError } from '../../lib/friendlyError';
import {
  allRigs,
  type BankEntry,
  outsideRevision,
  readBank,
  readyRevisions,
  recallBankEntry,
  rigTopologyLabel,
  writeBank,
  writeKeepReady,
} from '../../presetChoices';
import { readScenes } from '../../sceneFormat';
import { confirmLeavingEdits } from '../rig/unsavedGuard';
import { saveBankTone } from './addToBank';
import { BankActions } from './BankActions';
import { nextRigs, planBank, preparationOrder } from './bankPlan';
import { useBankRun } from './bankRun';
import { bankChains } from './bankSources';
import { stageBank } from './stageBank';

type Scene = { id: string; name: string };
/** The words for a preset while the bank it belongs to loads. */
const ARRIVING = {
  waiting: 'queued',
  preparing: 'preparing',
  ready: 'ready',
  failed: 'failed',
} as const;

async function readStartingScenes(revision: string) {
  const { manifest } = await rigDocument(revision);
  return readScenes<{ scenes: Scene[] }>(manifest)?.scenes ?? [];
}

// Count the whole catalog so an added copy keeps its label in the bank.
function labelRigs(rigs: RigPage['presets']) {
  const counts = new Map<string, number>();
  for (const { name } of rigs) counts.set(name, (counts.get(name) ?? 0) + 1);
  return new Map(
    rigs.map((rig) => {
      const duplicate = counts.get(rig.name)! > 1;
      const group = rig.origin === 'oxidal_example' ? 'oxidal' : rig.origin;
      const source =
        group === 'oxidal'
          ? 'Oxidal sounds'
          : group === 'tone3000'
            ? 'TONE3000'
            : 'Mine';
      return [
        rig.revision,
        {
          name: duplicate
            ? `${rig.name} · ${rig.revision.slice(0, 8)}`
            : rig.name,
          detail: duplicate
            ? `${source} · ${rigTopologyLabel({ ...rig, scenes: rig.scenes ?? [] })}`
            : undefined,
          source,
          group,
        } as const,
      ];
    }),
  );
}

/** The saved order and audio worker readback have separate lifetimes.
 * @see docs/library.md#gapless-preset-switching */
export function BankSection({
  connected,
  onOpenRig,
}: {
  connected: boolean;
  onOpenRig: () => void;
}) {
  const [entries, setEntries] = useState<BankEntry[] | null>(null);
  const [rigs, setRigs] = useState<RigPage['presets']>([]);
  const [profile, setProfile] = useState('');
  const [chains, setChains] = useState<Awaited<ReturnType<typeof bankChains>>>(
    new Map(),
  );
  const [chainError, setChainError] = useState('');
  const [loadingChains, setLoadingChains] = useState(false);
  const chainRead = useRef<AbortController | null>(null);
  // A partial save or failed membership write must not publish a second copy on retry.
  const [savedChains, setSavedChains] = useState(new Map<string, string>());
  useEffect(() => () => chainRead.current?.abort(), []);
  async function loadChains() {
    chainRead.current?.abort();
    const request = new AbortController();
    chainRead.current = request;
    setLoadingChains(true);
    setChains(new Map());
    setChainError('');
    try {
      const available = await bankChains(request.signal);
      if (!request.signal.aborted) setChains(available);
    } catch (cause) {
      if (!request.signal.aborted)
        setChainError(friendlyError(cause, 'read TONE3000 presets'));
    } finally {
      if (!request.signal.aborted) setLoadingChains(false);
    }
  }
  const [scenes, setScenes] = useState<Record<string, Scene[] | null>>({});
  const [audio, setAudio] = useState<RigAudioState | null>(null);
  const [error, setError] = useState('');
  const [changing, setChanging] = useState(false);
  const busy = useBankRun().busy || changing;
  const [reload, setReload] = useState(0);
  const { ask, dialog } = useConfirm();

  useEffect(() => {
    let active = true;
    if (!connected) return;
    void Promise.all([readBank(), allRigs()])
      .then(async ([bank, catalog]) => {
        if (!active) return;
        setEntries(bank);
        setRigs(catalog.presets);
        setProfile(catalog.native_profile);
        // The catalog lists scene names in order, without their IDs. Resolve
        // saved targets one at a time without delaying the bank itself.
        const known = new Set(catalog.presets.map((r) => r.revision));
        for (const { revision, scene } of bank) {
          if (!scene || !known.delete(revision)) continue;
          const list = await readStartingScenes(revision).catch(() => null);
          if (!active) return;
          setScenes((old) => ({ ...old, [revision]: list }));
        }
      })
      .catch((cause) => {
        if (active) setError(friendlyError(cause, 'read Gapless Bank'));
      });
    return () => {
      active = false;
    };
  }, [connected, reload]);

  useEffect(() => {
    if (!connected) return;
    const cancel = new AbortController();
    let timer: number | undefined;
    async function update() {
      try {
        const current = await rigAudioState(cancel.signal);
        if (!cancel.signal.aborted) setAudio(current);
      } catch {
        if (!cancel.signal.aborted) setAudio(null);
      } finally {
        if (!cancel.signal.aborted)
          timer = window.setTimeout(() => void update(), 3000);
      }
    }
    void update();
    return () => {
      cancel.abort();
      window.clearTimeout(timer);
    };
  }, [connected, reload, busy]);

  const names = useMemo(() => labelRigs(rigs), [rigs]);
  // The last answer about audio can be a few seconds old; this one is not.
  const loading = useBankLoading();
  const arriving = new Map(
    connected && loading?.state === 'preparing'
      ? loading.presets.map((preset) => [preset.revision, preset.state])
      : [],
  );
  const running = !!connected && audio?.phase === 'running';
  const loaded = new Set(running ? readyRevisions(audio) : []);
  const prepared = new Map(
    running ? audio.control?.prepared?.map((p) => [p.revision, p]) : [],
  );
  const playing = running ? audio.configured?.revision : null;
  const [whole, setWhole] = useState(false);
  const [extra, setExtra] = useState<string>();
  const [guide, setGuide] = useState(false);
  const [upcoming, setUpcoming] = useState<string[]>();
  const input = audio?.configured?.stream?.input;
  const {
    plan: planned,
    skipped,
    estimateBlock,
  } = planBank(entries ?? [], playing ?? '', rigs, {
    upcoming: whole ? undefined : upcoming,
    whole,
    configured: audio?.configured,
    guide:
      guide && input
        ? { frames: input.period_frames, rate: input.sample_rate }
        : undefined,
  });
  const memberIds = new Set(entries?.map((e) => e.revision));
  const previousExtra =
    audio && entries ? outsideRevision(entries, audio) : undefined;
  const complete =
    !!playing &&
    memberIds.has(playing) &&
    planned.length + 1 === memberIds.size;
  const library = complete ? (extra ?? previousExtra) || undefined : undefined;
  const fullOrder =
    whole && entries ? preparationOrder(entries, '', null, true) : [];
  // The extra rig runs last. Keep it off the same worker as 1A.
  if (
    fullOrder.length === 32 &&
    planned.length + (memberIds.has(playing ?? '') ? 1 : 0) === 32 &&
    (library || !memberIds.has(playing ?? ''))
  ) {
    fullOrder.push(fullOrder.shift()!);
  }
  const alternatives = whole
    ? fullOrder.filter((id) => planned.includes(id))
    : planned;
  const position =
    whole && playing
      ? memberIds.has(playing)
        ? fullOrder.indexOf(playing)
        : planned.length
      : guide || upcoming
        ? 0
        : audio?.configured?.active_position;
  const waiting = planned.filter((id) => !loaded.has(id));
  const retry = () => {
    setError('');
    setReload((n) => n + 1);
  };
  async function inspect(id: string) {
    const revision = entries?.find((e) => e.id === id)?.revision;
    if (!revision || scenes[revision] || !names.has(revision)) return;
    try {
      const list = await readStartingScenes(revision);
      setScenes((old) => ({ ...old, [revision]: list }));
    } catch (cause) {
      setError(friendlyError(cause, 'read starting scenes'));
    }
  }

  async function add(ids: string[]) {
    if (!entries || !connected || busy) return false;
    setChanging(true);
    setError('');
    let created = 0;
    try {
      const revisions: string[] = [];
      let converted = false;
      for (const id of ids) {
        const chain = chains.get(id);
        if (!chain) {
          if (!names.has(id))
            throw new Error('Reopen the picker to refresh the presets.');
          revisions.push(id);
          continue;
        }
        converted = true;
        let revision = savedChains.get(id);
        if (!revision) {
          const saved = await saveBankTone(chain.name, chain.tone, profile);
          created++;
          revision = saved.revision;
          setSavedChains((previous) =>
            new Map(previous).set(id, saved.revision),
          );
        }
        revisions.push(revision);
      }
      if (converted) setRigs((await allRigs()).presets);
      const current = await readBank();
      await writeKeepReady([
        ...current.map((entry) => entry.revision),
        ...revisions,
      ]);
      setEntries(await readBank());
      return true;
    } catch (cause) {
      const notice = created
        ? ` Saved ${created} ${created === 1 ? 'rig' : 'rigs'} in Mine. Retry here to reuse ${created === 1 ? 'it' : 'them'}.`
        : '';
      setError(friendlyError(cause, 'add presets to Gapless Bank') + notice);
      return false;
    } finally {
      setChanging(false);
    }
  }
  const choices = useMemo(() => {
    const members = new Set(entries?.map((e) => e.revision));
    const saved = [...names]
      .filter(([id]) => !members.has(id))
      .map(([id, { name, detail, group }]) => ({
        id,
        name,
        detail,
        source: group,
      }));
    const localChains = [...chains.values()]
      .filter(({ id }) => !members.has(savedChains.get(id) ?? ''))
      .map(({ id, name, detail, disabledReason, source }) => ({
        id,
        name,
        detail,
        disabledReason,
        source,
        createsRig: !savedChains.has(id),
      }));
    return [...saved, ...localChains];
  }, [chains, entries, names, savedChains]);

  async function change(id: string, action: BankAction) {
    if (!entries || !connected || busy) return;
    const index = entries.findIndex((e) => e.id === id);
    const entry = entries[index];
    if (!entry) return;
    const name = names.get(entry.revision)?.name ?? 'this rig';
    if (
      action.kind === 'remove' &&
      !(await ask({
        title: `Remove “${name}” from Gapless Bank?`,
        body: 'The preset stays in your Library. Controller buttons assigned to this entry will need reassignment.',
        confirm: 'Remove',
      }))
    )
      return;
    setChanging(true);
    setError('');
    try {
      if (action.kind === 'recall') {
        if (!(await confirmLeavingEdits(name))) return;
        await recallBankEntry(entry, playing ?? undefined);
        onOpenRig();
        return;
      }
      const current = await readBank();
      if (JSON.stringify(entries) !== JSON.stringify(current)) {
        setEntries(current);
        setError(
          'The bank changed on the device. Review the updated entries and try again.',
        );
        return;
      }
      const next = [...entries];
      if (action.kind === 'remove') next.splice(index, 1);
      if (action.kind === 'move') {
        next.splice(index, 1);
        next.splice(index + action.by, 0, entry);
      }
      if (action.kind === 'update')
        next[index] = { ...entry, ...action.options };
      setEntries(await writeBank(next));
    } catch (cause) {
      setError(
        friendlyError(
          cause,
          action.kind === 'recall' ? 'switch rigs' : 'update Gapless Bank',
        ),
      );
    } finally {
      setChanging(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-3">
      {dialog}
      {error && (
        <div role="alert">
          {error}{' '}
          <Button variant="outline" size="sm" onClick={retry}>
            Refresh
          </Button>
        </div>
      )}
      {!connected ? (
        <Caption>Reconnect to the device to manage Gapless Bank.</Caption>
      ) : !entries ? (
        !error && <Caption>Reading Gapless Bank…</Caption>
      ) : (
        <>
          <GaplessManager
            tools={
              <>
                <BankTools
                  tools={[
                    ...(running && input
                      ? [
                          {
                            id: 'order',
                            label: 'What loads first',
                            content: (
                              <BankPlanning
                                readOrder={async () => {
                                  const [order, monitor] = await Promise.all([
                                    setOrder(),
                                    monitoring(),
                                  ]);
                                  return {
                                    songs: nextRigs(
                                      order,
                                      monitor.set_entry?.entry.id,
                                    ),
                                    current: monitor.set_entry?.name,
                                  };
                                }}
                                disabled={busy}
                                whole={whole}
                                outside={
                                  complete
                                    ? rigs
                                        .filter(
                                          (r) => !memberIds.has(r.revision),
                                        )
                                        .map((r) => ({
                                          id: r.revision,
                                          name: names.get(r.revision)!.name,
                                        }))
                                    : []
                                }
                                library={library}
                                onLibrary={setExtra}
                                guide={guide}
                                onGuide={setGuide}
                                upcoming={upcoming}
                                onUpcoming={setUpcoming}
                                report={`${planned.length} to prepare · ${skipped.size} outside this plan · ${((input.period_frames * 1000) / input.sample_rate).toFixed(2)} ms per block${audio.telemetry ? ' · DSP p95 ' + (audio.telemetry.process_us_p95 / 1000).toFixed(2) + ' ms · ' + audio.telemetry.xruns + ' xruns' : ''}`}
                              />
                            ),
                          },
                        ]
                      : []),
                    ...(entries.length
                      ? [
                          {
                            id: 'levels',
                            label: 'Compare levels',
                            content: (
                              <BankLevels
                                refresh={reload}
                                entries={entries.map((e) => ({
                                  ...e,
                                  name:
                                    names.get(e.revision)?.name ??
                                    'Unavailable',
                                }))}
                              />
                            ),
                          },
                        ]
                      : []),
                    {
                      id: 'stage',
                      label: 'Stage 32 set',
                      content: (
                        <StageBank
                          disabled={busy}
                          read={async () => stageBank(rigs, await readBank())}
                          add={add}
                        />
                      ),
                    },
                  ]}
                />
                {running && guide && estimateBlock && (
                  <EstimateNotice block={estimateBlock} />
                )}
              </>
            }
            picker={{
              onOpen: loadChains,
              loadingChains,
              chainError,
              onRetryChains: loadChains,
              presets: choices,
              add,
              error: error && <div role="alert">{error}</div>,
            }}
            disabled={busy}
            onAction={(id, a) => void change(id, a)}
            onInspect={(id) => void inspect(id)}
            entries={entries.map((entry) => {
              const rig = names.get(entry.revision);
              const failure =
                prepared.get(entry.revision)?.error ??
                (!rig ? 'Rig missing from the Library' : undefined);
              const waitingReason =
                running &&
                !loaded.has(entry.revision) &&
                !arriving.has(entry.revision)
                  ? (skipped.get(entry.revision) ?? 'In the next restart plan')
                  : undefined;
              return {
                ...entry,
                name:
                  rig?.name ?? `Missing rig · ${entry.revision.slice(0, 8)}`,
                source: rig?.source ?? 'Unavailable',
                scenes: scenes[entry.revision] ?? [],
                loadingScene:
                  !!rig &&
                  !!entry.scene &&
                  scenes[entry.revision] === undefined,
                reason: failure ?? waitingReason,
                state: arriving.has(entry.revision)
                  ? ARRIVING[arriving.get(entry.revision)!]
                  : playing === entry.revision
                    ? 'playing'
                    : failure
                      ? 'failed'
                      : loaded.has(entry.revision)
                        ? 'ready'
                        : 'waiting',
              };
            })}
          >
            <BankActions
              members={entries.map((e) => e.revision)}
              playing={playing}
              preview={
                audio
                  ? { audio, entries, planned: alternatives, position, library }
                  : undefined
              }
              whole={whole}
              onWhole={
                running && input
                  ? (value) => {
                      setWhole(value);
                      setGuide(false);
                      setUpcoming(undefined);
                      setExtra(undefined);
                    }
                  : undefined
              }
              nameOf={(id) =>
                names.get(id)?.name ?? `Missing rig · ${id.slice(0, 8)}`
              }
              canPrepare={
                running &&
                planned.length > 0 &&
                (waiting.length > 0 || whole || library !== previousExtra)
              }
              disabled={busy}
              onRefresh={retry}
            />
          </GaplessManager>
          {!running && (
            <Caption>
              {audio
                ? 'Play a saved rig to prepare your bank.'
                : 'Waiting for audio status.'}
            </Caption>
          )}
          {playing &&
            !guide &&
            [...skipped.keys()].some(
              (id) => names.has(id) && !loaded.has(id),
            ) && (
              <Caption>
                This plan requests {planned.length} additional rigs. Pin a
                waiting rig or move it up to include it in the next restart.
              </Caption>
            )}
        </>
      )}
    </div>
  );
}
