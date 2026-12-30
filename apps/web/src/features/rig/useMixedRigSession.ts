// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useCallback, useEffect, useRef, useState } from 'react';

import { autoDiscard } from '@oxidal/design-system/lib/rig-preferences';

import {
  installedLv2,
  libraryCatalog,
  type Lv2Plugin,
  presetArtwork,
  publishRig,
  removalPreview,
  removePreset,
  type RigAudioAction,
  rigAudioCommand,
  type RigAudioState,
  rigAudioState,
  type RigControl,
  type RigDocument,
  rigDocument,
  rigLibrary,
  sceneDraft as sharedSceneDraft,
} from '../../api';
import { EditQueue } from '../../editQueue';
import type { RigPublish, VersionTarget } from '../../generated/contract';
import {
  errorDetails,
  friendlyError,
  isNetworkFailure,
} from '../../lib/friendlyError';
import { useFailure } from '../../lib/useFailure';
import { useNarrow } from '../../lib/useNarrow';
import { setPerform, usePerform } from '../../performState';
import {
  discardsSceneEdits,
  playChoice,
  playSavedTone3000,
  playScenes,
  type PresetChoice,
  readyRevisions,
} from '../../presetChoices';
import { routeAfter } from '../../rigChain';
import { type DraftEffect, sceneRig } from '../../rigDraft';
import {
  buildRoute,
  buildSceneRoute,
  insertInSceneMixRoute,
  moveInSceneMixRoute,
  readRoute,
  removeInSceneMixRoute,
  type Route,
  type RouteAt,
  routeInsertAt,
  routeInsertPresets,
  routeMoveTo,
  routePathStep,
  routeRemove,
  routeSplitAt,
  routeStep,
  sceneTones,
} from '../../rigRoute';
import { keepScenes, retainActiveScene, updateScenes } from '../../sceneEdit';
import { readScenes, writeScenes } from '../../sceneFormat';
import { canPreviewNativeBypass } from '../../sceneNativeBypass';
import { useProtect } from '../stage/stageState';
import {
  key,
  laneBlockId,
  mixedRigViewModel,
  samePreset,
  type SceneDraft,
  type SceneGain,
} from './mixedRigViewModel';
import {
  changedNativeBlocks,
  type NativeHistory,
  nativeStep,
  observeNative,
} from './nativeHistory';
import { applyTogether } from './pathSides';
import {
  afterStep,
  historyTarget,
  parseHistory,
  recordEdit,
  type RigHistory,
} from './rigHistory';
import { usePresetBlocks } from './rigLoad';
import { RigSwitchTiming } from './rigSwitchTiming';
import {
  keepTurned,
  readTurned,
  type TurnedInScene,
  turnedKey,
} from './turnedInScene';

/**
 * State and commands of the sounding mixed rig: confirmed-state polling, the
 * opened document, the shared scene draft, chain rebuilds, control edits and
 * copy-on-edit. `view` is the pure view model once the rig can be shown.
 * @see docs/mixed-engine.md
 * @see docs/interface.md
 */

// Returning to the same preset starts a new control session.
function samePlayingRig(
  before: RigAudioState | null,
  after: RigAudioState | null,
) {
  return !!(
    before?.phase === 'running' &&
    after?.phase === 'running' &&
    before.session === after.session &&
    before.control &&
    after.control &&
    before.control.session === after.control.session &&
    before.control.source_revision === before.configured?.revision &&
    before.control.source_revision === after.control.source_revision &&
    after.control.source_revision === after.configured?.revision
  );
}

/** A stopped or failed rig still holds its preset: edits become its draft. */
function draftable(state: RigAudioState | null): state is RigAudioState {
  return (
    !!state?.configured &&
    (state.phase === 'stopped' || state.phase === 'failed')
  );
}
/** The same rig, playing or not playing, with no other preset opened between. */
function sameEditableRig(
  before: RigAudioState | null,
  after: RigAudioState | null,
) {
  return (
    samePlayingRig(before, after) ||
    (draftable(before) &&
      draftable(after) &&
      before.session === after.session &&
      before.configured?.revision === after.configured?.revision)
  );
}
/** Plays the edited revision, or for a rig that is not playing keeps it as the
 * draft that Resume or Retry will play. */
async function settleRevision(revision: string) {
  const rig = await rigAudioState();
  if (draftable(rig)) await rigAudioCommand(rig, { kind: 'draft', revision });
  else await playScenes(revision);
}

/** An edit that names the rig state it expects, pointed at the state now. */
function rebase(action: RigAudioAction, state: RigAudioState): RigAudioAction {
  const command = (action as { command?: Record<string, unknown> }).command;
  if (
    !state.control ||
    !command ||
    !('session' in command) ||
    !('expected_revision' in command)
  )
    return action;
  return {
    ...action,
    command: {
      ...command,
      session: state.control.session,
      expected_revision: state.control.revision,
    },
  } as RigAudioAction;
}

export function useMixedRigSession({
  focus = false,
  connected,
  onPlaying,
  onPlayingRevision,
  onPresent,
  otherPlaying,
}: {
  focus?: boolean;
  connected: boolean;
  onPlaying: (name: string | null) => void;
  onPlayingRevision?: (revision: string | null) => void;
  onPresent: (present: boolean) => void;
  otherPlaying: boolean;
}) {
  const [state, setState] = useState<RigAudioState | null>(null);
  const [document, setDocument] = useState<RigDocument | null>(null);
  const [selection, setSelection] = useState<{
    revision: string;
    node: string;
  } | null>(() => {
    try {
      const v: unknown = JSON.parse(
        sessionStorage.getItem('oxidal.mixed.selection') ?? 'null',
      );
      return v &&
        typeof v === 'object' &&
        'revision' in v &&
        typeof v.revision === 'string' &&
        'node' in v &&
        typeof v.node === 'string'
        ? { revision: v.revision, node: v.node }
        : null;
    } catch {
      return null;
    }
  });
  const [picker, setPicker] = useState<{
    opening: RigAudioState;
    request?: number;
    node: string;
    target: string;
    name: string;
    insert: boolean;
    format?: 'nam' | 'ir';
    allowedFormat?: 'nam' | 'ir';
    droppedFile?: File;
    reorder?: { lane: 'left' | 'right'; block_ids: string[] };
    /** Start on one model of a TONE3000 tone, from the block editor's list. */
    start?: { tone: number; model: number; label: string };
  } | null>(null);
  const [adding, setAdding] = useState(false);
  /** The rig canvas's open chooser: a gap's Add or split menu, an effect to
   * add or split in at a gap, or the effect replacing a block. */
  const [canvasChoice, setCanvasChoice] = useState<
    | {
        kind: 'gap' | 'add' | 'split';
        at: RouteAt;
        inside?: {
          node: string;
          target: string;
          after: string;
          opening: RigAudioState;
        };
      }
    | { kind: 'replace'; id: string }
    | null
  >(null);
  // An empty lane slot the player tapped: which node, which slot.
  const [laneSlot, setLaneSlot] = useState<{
    node: string;
    target: string;
    opening?: RigAudioState;
    reorder?: { lane: 'left' | 'right'; block_ids: string[] };
  } | null>(null);
  const [insertion, setInsertion] = useState<{
    opening: RigAudioState;
    node: string;
    format: 'nam' | 'ir';
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [routingSplit, setRoutingSplit] = useState<string | null>(null);
  const narrow = useNarrow();
  const [requestedPreset, setRequestedPreset] = useState<PresetChoice | null>(
    null,
  );
  const switching = requestedPreset !== null;
  const requesting = useRef(false);
  /** The scene tapped last, while another recall is still being sent. */
  const wantedScene = useRef<string | null>(null);
  const recallingScene = useRef(false);
  /** Path levels and pans waiting for the move that is being sent. */
  const pathMoves = useRef<{
    session: string | undefined;
    values: Map<string, [RigControl['target'], number]>;
    run: Promise<void> | null;
  }>({ session: undefined, values: new Map(), run: null });
  const [discardOpening, setDiscardOpening] = useState<RigAudioState | null>(
    null,
  );
  // A scenes preset waiting on the player: opening it drops unsaved edits here.
  const [discarding, setDiscarding] = useState<PresetChoice | null>(null);
  const [eqBusy, setEqBusy] = useState(false);
  const [nativeSelection, setNativeSelection] = useState<{
    node: string;
    target: string;
  } | null>(null);
  const [error, setError] = useState('');
  /** Failed chain edits keep their recovery action (7.24). */
  const {
    failure: editFailure,
    fail: failEdit,
    clear: clearEdit,
  } = useFailure();
  const [readFailure, setReadFailure] = useState<{
    message: string;
    offline: boolean;
  }>();
  const readError = readFailure?.message ?? '';
  const [name, setName] = useState('');
  const [saveOpening, setSaveOpening] = useState<RigAudioState | null>(null);
  const [sceneDraft, setSceneDraft] = useState<{
    session: string;
    scene: string;
  } | null>(readSceneEdit);
  /** Update scene writes here; Save persists it (7.7). Bound to one session. */
  const [sceneUpdates, setSceneUpdates] = useState<SceneDraft | null>(
    readSceneDraft,
  );
  const latestUpdates = useRef(sceneUpdates);
  useEffect(() => {
    latestUpdates.current = sceneUpdates;
  }, [sceneUpdates]);
  const turned = useRef<TurnedInScene | null>(null);
  /** Remembers a knob that was turned here, with the scene it belongs to. */
  function noteTurned(target: RigControl['target'], value: number) {
    const control = current.current?.control;
    const key = turnedKey(target);
    const scene =
      control?.scene ??
      (sceneDraft?.session === control?.session ? sceneDraft?.scene : null);
    if (!control || !key || !scene) return;
    const now = turned.current;
    if (now?.session !== control.session || now.scene !== scene)
      turned.current = {
        session: control.session,
        scene,
        values: new Map(),
      };
    turned.current!.values.set(key, value);
  }
  /** Before another scene takes over, keeps what was turned in this one. */
  function keepTurnedKnobs() {
    const control = current.current?.control;
    const now = turned.current;
    turned.current = null;
    if (!control || !now || now.session !== control.session) return;
    const kept = keepTurned(now, control, latestUpdates.current);
    if (!kept) return;
    latestUpdates.current = kept;
    setSceneUpdates(kept);
  }
  // A footswitch or another screen can choose the next scene too.
  const playing = state?.control;
  useEffect(() => {
    const now = turned.current;
    if (!playing || !now) return;
    if (playing.session !== now.session) turned.current = null;
    else if (!playing.scene || playing.scene === now.scene)
      readTurned(now, playing.controls);
    else keepTurnedKnobs();
  }, [playing]);
  const [namingScene, setNamingScene] = useState<string | null>(null);
  /** Save while the heard mix differs from its scene asks what to keep (V37). */
  const [saveReview, setSaveReview] = useState(false);
  // Protect keeps the rig playable and scenes switching, but locks editing.
  const protectedMode = useProtect(connected).protect === true;
  const [copyOnEdit, setCopyOnEdit] = useState<{
    copy: string;
    source: string;
    sourceName: string;
    sourceKind?: 'original' | 'owned';
  } | null>(() => {
    try {
      const saved: unknown = JSON.parse(
        sessionStorage.getItem('oxidal.mixed.copy-on-edit') ?? 'null',
      );
      return saved &&
        typeof saved === 'object' &&
        'copy' in saved &&
        typeof saved.copy === 'string' &&
        'source' in saved &&
        typeof saved.source === 'string' &&
        'sourceName' in saved &&
        typeof saved.sourceName === 'string'
        ? {
            copy: saved.copy,
            source: saved.source,
            sourceName: saved.sourceName,
            sourceKind:
              'sourceKind' in saved &&
              (saved.sourceKind === 'original' || saved.sourceKind === 'owned')
                ? saved.sourceKind
                : undefined,
          }
        : null;
    } catch {
      return null;
    }
  });
  const promoting = useRef(false);
  const resolvingCopy = useRef(false);
  const [edit, setEdit] = useState<{
    control: RigControl;
    value: number;
  } | null>(null);
  const current = useRef<RigAudioState | null>(null);
  const alive = useRef(false);
  const sending = useRef(false);
  const generation = useRef(0);
  const queue = useRef<EditQueue<RigAudioState> | null>(null);
  const latest = useRef(0);
  const [timing] = useState(() => new RigSwitchTiming());
  const checkStartup = useRef<(() => void) | null>(null);
  const [native, setNative] = useState<NativeHistory | null>(null);
  const accept = useCallback(
    (next: RigAudioState, action?: RigAudioAction, direction?: -1 | 1) => {
      if (!alive.current) return;
      const previous = current.current;
      if (
        previous?.session === next.session &&
        (previous.revision > next.revision ||
          (previous.revision === next.revision &&
            previous.control &&
            next.control &&
            previous.control.session === next.control.session &&
            previous.control.revision > next.control.revision))
      )
        return;
      // Discard any older poll still in flight, even across audio sessions.
      generation.current++;
      timing.accept(previous, next);
      current.current = next;
      if (
        next.phase === 'starting' &&
        (previous?.phase !== 'starting' ||
          previous.configured?.revision !== next.configured?.revision)
      )
        checkStartup.current?.();
      setNative((previous) =>
        observeNative(
          previous,
          next,
          action?.kind === 'authoring'
            ? { command: action.command, direction }
            : undefined,
        ),
      );
      setState(next);
    },
    [timing],
  );
  useEffect(() => {
    alive.current = true;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    // A new worker starts asynchronously. Check for its first confirmed sound
    // promptly, then return to the ordinary cadence even if startup stalls.
    let reading = false;
    let quickChecks = 0;
    const schedule = () => {
      clearTimeout(timer);
      const starting = current.current?.phase === 'starting' && quickChecks > 0;
      if (starting) quickChecks--;
      const measuring = current.current?.control?.authoring?.some(
        (row) =>
          row.status.tools &&
          (row.status.tools.tuner_enabled ||
            row.status.tools.balance.state === 'listening' ||
            row.status.tools.alignment.state === 'listening'),
      );
      timer = setTimeout(() => void tick(), starting || measuring ? 150 : 750);
    };
    checkStartup.current = () => {
      quickChecks = 10;
      if (!reading) schedule();
    };
    const tick = async () => {
      reading = true;
      const requested = generation.current;
      const canApply = () =>
        active &&
        !sending.current &&
        !requesting.current &&
        requested === generation.current;
      try {
        if (!canApply()) return;
        const next = await rigAudioState();
        if (canApply()) {
          accept(next);
          setReadFailure(undefined);
        }
      } catch (cause) {
        if (canApply()) {
          const message = friendlyError(cause, 'read the rig');
          const offline = isNetworkFailure(cause);
          setReadFailure((previous) =>
            previous?.message === message && previous.offline === offline
              ? previous
              : { message, offline },
          );
        }
      } finally {
        reading = false;
        if (active) schedule();
      }
    };
    void tick();
    return () => {
      active = false;
      alive.current = false;
      checkStartup.current = null;
      clearTimeout(timer);
      void queue.current?.finish(latest.current).catch(() => {});
    };
  }, [accept]);
  const revision = state?.configured?.revision;
  const awaitingControl =
    state?.phase === 'running' &&
    (!state.control || state.control.source_revision !== revision);
  const [documentFailure, setDocumentFailure] = useState<{
    revision: string;
    message: string;
  } | null>(null);
  const [documentAttempt, setDocumentAttempt] = useState(0);
  function retryDocument() {
    setDocumentFailure(null);
    setDocumentAttempt((attempt) => attempt + 1);
  }
  /** Preset documents by revision, fetched ahead of a switch so the new rig
   * draws at once instead of emptying while its document loads. A revision
   * is immutable, so a cached document never goes stale. */
  const documents = useRef(new Map<string, Promise<RigDocument>>());
  // Warming the prepared bank must not redraw the playing rig. The active
  // revision's effect below publishes its own document when it resolves.
  const loaded = useRef(new Map<string, RigDocument>());
  const loadDocument = useCallback(
    (id: string) => {
      let pending = documents.current.get(id);
      if (!pending) {
        pending = rigDocument(id).then((result) => {
          if (result.revision !== id)
            throw new Error(
              'The device returned a different preset. Try again.',
            );
          return result;
        });
        documents.current.set(id, pending);
        pending.then(
          (d) => {
            if (alive.current) {
              timing.document(id, true);
              loaded.current.set(id, d);
            }
          },
          // A failed read is not kept, so the next look tries again.
          () => {
            if (alive.current) timing.document(id, false);
            documents.current.delete(id);
          },
        );
      }
      return pending;
    },
    [timing],
  );
  useEffect(() => {
    let active = true;
    if (revision)
      void loadDocument(revision)
        .then((d) => {
          if (active) {
            setDocumentFailure(null);
            setDocument(d);
            setName(d.manifest.name);
          }
        })
        .catch((e: unknown) => {
          if (active)
            setDocumentFailure({
              revision,
              message: friendlyError(e, 'load the signal path'),
            });
        });
    return () => {
      active = false;
    };
  }, [revision, loadDocument, documentAttempt]);
  // Prepared presets (set lists, MIDI program changes) load in the background.
  const preparedKey = (state?.control?.prepared ?? [])
    .map((p) => p.revision)
    .join(' ');
  useEffect(() => {
    for (const id of preparedKey.split(' '))
      if (id) void loadDocument(id).catch(() => {});
  }, [preparedKey, loadDocument]);
  const matching = awaitingControl
    ? null
    : document?.revision === revision
      ? document
      : ((revision ? loaded.current.get(revision) : undefined) ?? null);
  const documentError =
    !matching &&
    !awaitingControl &&
    documentFailure &&
    documentFailure.revision === revision
      ? documentFailure.message
      : '';
  // An error belongs to the preset it happened on; opening another clears it.
  // So does a + choice: its position is in the preset where + was pressed.
  const presetId = matching?.manifest.id;
  const errorPreset = useRef(presetId);
  useEffect(() => {
    if (presetId && errorPreset.current && presetId !== errorPreset.current) {
      setError('');
      setCanvasChoice(null);
    }
    if (presetId) errorPreset.current = presetId;
  }, [presetId]);
  const sourceOrigin = (() => {
    const value = matching?.manifest.extensions['urn:oxidal:authoring']?.origin;
    return value === 'tone3000' || value === 'oxidal_example' ? value : 'mine';
  })();
  // Unsaved scene updates survive a reload of this tab; they stay bound to
  // the audio session, so a restarted or different preset ignores them.
  useEffect(() => {
    try {
      if (sceneUpdates)
        sessionStorage.setItem(SCENE_DRAFT_KEY, JSON.stringify(sceneUpdates));
      else sessionStorage.removeItem(SCENE_DRAFT_KEY);
    } catch {
      /* storage unavailable: the draft lives only in this page */
    }
  }, [sceneUpdates]);
  // The device holds the same draft for every browser (7.7): another tab or
  // device sees Update scene at once, and a new tab picks it up. An older
  // daemon without it leaves the draft to this tab, as before.
  const draftRevision = useRef<number | null>(null);
  const draftFromDevice = useRef(false);
  const draftPushes = useRef(0);
  const draftShared = useRef(true);
  const draftConflictRef = useRef(false);
  const [draftConflict, setDraftConflict] = useState(false);
  const remoteDraft = useRef<SceneDraft | null>(null);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const remote = await sharedSceneDraft();
        if (!active) return;
        if (!remote) {
          draftShared.current = false;
          return;
        }
        if (draftPushes.current || remote.revision === draftRevision.current)
          return;
        remoteDraft.current = (remote.draft as SceneDraft | null) ?? null;
        if (draftConflictRef.current) {
          draftRevision.current = remote.revision;
          return;
        }
        const first = draftRevision.current === null;
        draftRevision.current = remote.revision;
        if (first && !remote.draft) {
          // This tab kept a draft from before; share it.
          setSceneUpdates((local) => {
            if (local) void pushDraft(local);
            return local;
          });
          return;
        }
        const next = (remote.draft as SceneDraft | null) ?? null;
        setSceneUpdates((local) => {
          if (JSON.stringify(local) === JSON.stringify(next)) return local;
          draftFromDevice.current = true;
          return next;
        });
      } catch {
        /* unreachable for now; the next poll tries again */
      } finally {
        if (active && draftShared.current)
          timer = setTimeout(() => void poll(), 1500);
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  async function pushDraft(draft: SceneDraft | null) {
    if (!draftShared.current) return;
    draftPushes.current++;
    try {
      const saved = await sharedSceneDraft({
        draft: draft && { ...draft, added: draft.added ?? [] },
        expected_revision: draftRevision.current ?? undefined,
      });
      if (saved) draftRevision.current = saved.revision;
    } catch {
      draftConflictRef.current = true;
      setDraftConflict(true);
      setError(
        'These scene edits could not be shared. Your draft is kept in this browser. Review the current scenes before trying again.',
      );
    } finally {
      draftPushes.current--;
    }
  }
  useEffect(() => {
    if (draftFromDevice.current) {
      draftFromDevice.current = false;
      return;
    }
    if (draftRevision.current !== null && !draftConflictRef.current)
      void pushDraft(sceneUpdates);
  }, [sceneUpdates]);
  useEffect(() => {
    try {
      if (sceneDraft)
        sessionStorage.setItem(SCENE_EDIT_KEY, JSON.stringify(sceneDraft));
      else sessionStorage.removeItem(SCENE_EDIT_KEY);
    } catch {
      /* storage unavailable */
    }
  }, [sceneDraft]);
  useEffect(() => {
    if (copyOnEdit)
      sessionStorage.setItem(
        'oxidal.mixed.copy-on-edit',
        JSON.stringify(copyOnEdit),
      );
    else sessionStorage.removeItem('oxidal.mixed.copy-on-edit');
  }, [copyOnEdit]);
  // Structural edits have no live parameter delta. Compare with the saved
  // graph, including after reloading an unsaved working copy.
  const sourceRevision =
    focus && copyOnEdit?.copy === revision && !copyOnEdit?.sourceKind
      ? copyOnEdit?.source
      : undefined;
  const [savedGraph, setSavedGraph] = useState<RigDocument | null>(null);
  useEffect(() => {
    if (!sourceRevision) return;
    let active = true;
    void loadDocument(sourceRevision)
      .then((source) => {
        if (active) setSavedGraph(source);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [sourceRevision, loadDocument]);
  const [catalogName, setCatalogName] = useState<{
    revision: string;
    name: string;
  }>();
  // The device marks an edit's copy of a preset that is not in Mine as an
  // unsaved working copy, and the mark follows every later edit. The banner
  // follows the playing revision's mark, so it also returns after a reload.
  useEffect(() => {
    if (!revision || (copyOnEdit && copyOnEdit.copy === revision)) return;
    let live = true;
    void Promise.resolve()
      .then(() => libraryCatalog())
      .then((catalog) => {
        if (!live || resolvingCopy.current) return;
        const item = catalog.items.find(
          (i) => i.kind === 'rig' && i.id === revision,
        );
        if (item) setCatalogName({ revision, name: item.name });
        const source = item?.working_of;
        if (!item || !source) {
          setCopyOnEdit(null);
          return;
        }
        const from = catalog.items.find(
          (i) => i.id === source && i.kind !== 'graph',
        );
        setCopyOnEdit({
          copy: revision,
          source,
          sourceName: from?.name ?? item.name,
          sourceKind:
            from?.kind === 'original' || from?.kind === 'owned'
              ? from.kind
              : undefined,
        });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [revision, copyOnEdit]);
  useEffect(() => {
    if (copyOnEdit) setPerform({ on: false });
  }, [copyOnEdit]);
  // Each TONE3000 block's type (amp, cab, pedal…) for its icon, by node and
  // block id, read from the artwork of the preset the node was made from.
  const [gears, setGears] = useState<Record<string, Record<string, string>>>(
    {},
  );
  useEffect(() => {
    const abort = new AbortController();
    const instances = matching?.manifest.tone3000.instances ?? [];
    const resources = matching?.manifest.resources ?? [];
    void Promise.all(
      instances.map(async (instance) => {
        const sha = resources.find((r) => r.id === instance.preset)?.sha256;
        if (!sha) return [instance.id, {}] as const;
        for (const owned of [true, false]) {
          try {
            const items = await presetArtwork(sha, owned, abort.signal);
            return [
              instance.id,
              Object.fromEntries(items.map((i) => [i.block_id, i.gear ?? ''])),
            ] as const;
          } catch {
            /* try the other library, then go without icons */
          }
        }
        return [instance.id, {}] as const;
      }),
    ).then((pairs) => {
      if (!abort.signal.aborted) setGears(Object.fromEntries(pairs));
    });
    return () => abort.abort();
  }, [matching]);
  const [editing, setEditing] = useState(false);
  /** An edit's new version is still starting after the edit itself is sent:
   * the Rig keeps the chain it had until the new version plays. */
  const [applying, setApplying] = useState(false);
  if (applying && !editing && state?.phase !== 'starting') setApplying(false);
  const holdName = !!focus && applying;
  // Keeping a working copy can rename its catalogue entry without rewriting the bundle.
  const displayName =
    focus && copyOnEdit && copyOnEdit.copy === revision
      ? copyOnEdit.sourceName
      : catalogName && catalogName.revision === revision
        ? catalogName.name
        : (matching?.manifest.name ??
          (holdName ? document?.manifest.name : undefined));
  useEffect(() => {
    onPlaying(
      state?.phase === 'running' || holdName ? (displayName ?? 'Rig') : null,
    );
  }, [state?.phase, holdName, displayName, onPlaying]);
  useEffect(() => {
    if (holdName || !state?.phase || state.phase === 'starting') return;
    onPlayingRevision?.(state.phase === 'running' ? (revision ?? null) : null);
  }, [holdName, state?.phase, revision, onPlayingRevision]);
  const checked = !!state || !!readError;
  useEffect(() => {
    if (!checked) return;
    onPresent(
      !!state?.configured && state.phase !== 'unavailable' && !otherPlaying,
    );
  }, [checked, state?.configured, state?.phase, otherPlaying, onPresent]);
  async function exportWorkingRig(opening: RigAudioState, name: string) {
    let cursor = await rigAudioCommand(opening, {
      kind: 'save',
      name,
      working: true,
    });
    accept(cursor);
    const until = performance.now() + 65_000;
    while (cursor.save?.running) {
      if (performance.now() > until)
        throw new Error('The working rig took too long to prepare.');
      await new Promise((resolve) => setTimeout(resolve, 150));
      cursor = await rigAudioState();
      accept(cursor);
    }
    if (cursor.save?.error) throw new Error(cursor.save.error);
    const revision = cursor.save?.saved_revision;
    if (!revision) throw new Error('The device did not return a working rig.');
    if (
      cursor.control?.session !== opening.control?.session ||
      cursor.control?.revision !== opening.control?.revision
    )
      throw new Error(
        'The playing sound changed while preparing the working rig.',
      );
    return revision;
  }
  async function promoteMixedEdit(after: RigAudioState) {
    const source = matching;
    if (
      !source ||
      sourceOrigin !== 'tone3000' ||
      copyOnEdit ||
      promoting.current ||
      !after.control?.modified
    )
      return;
    promoting.current = true;
    try {
      const copyName =
        Array.from(source.manifest.name).slice(0, 100).join('').trim() ||
        'My preset';
      // Unlisted until the player chooses Save a copy or Discard.
      const copy = await exportWorkingRig(after, copyName);
      // Held as an edit until the copy's audio reports, so the state
      // between the two never lets the chain disappear.
      setEditing(true);
      setApplying(true);
      try {
        await playScenes(copy);
        accept(await rigAudioState());
      } finally {
        if (alive.current) setEditing(false);
      }
      setCopyOnEdit({
        copy,
        source: source.revision,
        sourceName: source.manifest.name,
      });
    } finally {
      promoting.current = false;
    }
  }
  /** Oxidal controls stay live against their saved values until Save. For a
   * TONE3000 chain, promote the completed edit to an unsaved Oxidal copy. */
  async function command(
    action: RigAudioAction,
    promote = true,
    opening?: RigAudioState,
    direction?: -1 | 1,
  ) {
    const before = current.current;
    if (!before || sending.current || requesting.current) return;
    if (
      action.kind !== 'stop' &&
      action.kind !== 'restart' &&
      (!connected ||
        readError ||
        !matching ||
        !samePlayingRig(state, before) ||
        ('command' in action &&
          'session' in action.command &&
          action.command.session !== before.control?.session) ||
        (opening && !samePlayingRig(opening, before)))
    )
      return;
    if (action.kind === 'switch')
      timing.start(before, action.command.revision, 'prepared');
    const control = before.control;
    if (action.kind === 'branch' && control?.scene)
      setSceneDraft({ session: control.session, scene: control.scene });
    generation.current++;
    sending.current = true;
    // Live performance commands return confirmed state without rebuilding the
    // Rig. Keeping the global busy flag for them disabled the canvas and made
    // every slider step or scene recall flash the whole screen.
    const holdRig = ![
      'control',
      'scene',
      'branch',
      'stomp_group',
      'morph',
    ].includes(action.kind);
    if (holdRig) setBusy(true);
    setError('');
    try {
      let next: RigAudioState;
      const target = action.kind === 'control' ? action.command.target : null;
      if (
        action.kind === 'control' &&
        target?.kind === 'native' &&
        before.control?.authoring?.some((r) => r.node === target.node)
      ) {
        const token = crypto.randomUUID();
        let cursor = before;
        cursor = await rigAudioCommand(cursor, {
          kind: 'authoring',
          command: {
            session: cursor.control!.session,
            expected_revision: cursor.control!.revision,
            node: target.node,
            action: {
              kind: 'gesture',
              edit: {
                phase: 'begin',
                owner: 'mixed-toggle',
                token,
                target: target.parameter,
              },
            },
          },
        });
        next = await rigAudioCommand(cursor, {
          kind: 'authoring',
          command: {
            session: cursor.control!.session,
            expected_revision: cursor.control!.revision,
            node: target.node,
            action: {
              kind: 'gesture',
              edit: {
                phase: 'commit',
                owner: 'mixed-toggle',
                token,
                sequence: 1,
                value: action.command.value,
              },
            },
          },
        });
        accept(next);
      } else {
        try {
          next = await rigAudioCommand(opening ?? before, action);
        } catch (first) {
          // Refresh a moved revision only within the original session and scene.
          if (opening || !/state_conflict/.test(errorDetails(first)))
            throw first;
          const fresh = await rigAudioState();
          accept(fresh);
          if (
            !samePlayingRig(before, fresh) ||
            // A chosen scene is wanted whichever scene is playing by now.
            (action.kind !== 'scene' &&
              before.control?.scene !== fresh.control?.scene)
          )
            throw first;
          next = await rigAudioCommand(fresh, rebase(action, fresh));
        }
        accept(next, action, direction);
      }
      // Putting a scene's kept values back is not a new change.
      if (action.kind === 'control' && !recallingScene.current)
        noteTurned(action.command.target, action.command.value);
      if (
        promote &&
        // Keep Focus slider changes on the sounding worker. Exporting a
        // working copy here reloads the rig in the middle of a drag.
        !(focus && action.kind === 'control') &&
        [
          'authoring',
          'control',
          'eq',
          'model',
          'apply_block_settings',
        ].includes(action.kind)
      )
        await promoteMixedEdit(next);
      return true;
    } catch (cause) {
      if (action.kind === 'switch') timing.failed('request-failed');
      setError(friendlyError(cause, 'update the rig'));
      try {
        accept(await rigAudioState());
      } catch {
        if (action.kind === 'switch') timing.failed('readback-failed');
      }
      return false;
    } finally {
      sending.current = false;
      if (alive.current && holdRig) setBusy(false);
    }
  }
  /** Saves the scene draft in one publish; `withMix` also updates the scene
   * being edited to the mix heard now. */
  function saveScenes(
    withMix: boolean,
    withControls: SceneDraft['controls'] = {},
    withNativeControls: SceneDraft['native_controls'] = {},
  ) {
    const { editingScene, drafts, editingSceneGains, addedScenes } = view!;
    setSaveReview(false);
    const gains =
      withMix && editingScene
        ? { ...drafts, [editingScene.id]: editingSceneGains }
        : drafts;
    // Effect settings drafted with Update scene, plus any the caller adds.
    const controls = {
      ...(sceneUpdates?.session === current.current?.control?.session
        ? (sceneUpdates?.controls ?? {})
        : {}),
      ...withControls,
    };
    return rebuild(
      ({ opened, live, name }) =>
        updateScenes(
          opened,
          gains,
          current.current?.control?.scene ?? undefined,
          live,
          name,
          addedScenes,
          controls,
          sceneUpdates &&
            sceneUpdates.session === current.current?.control?.session
            ? (sceneUpdates.bypass ?? {})
            : {},
          {
            ...(sceneUpdates?.session === current.current?.control?.session
              ? (sceneUpdates?.native_controls ?? {})
              : {}),
            ...withNativeControls,
          },
          current.current?.control?.capture_defaults ?? [],
          sceneUpdates &&
            sceneUpdates.session === current.current?.control?.session
            ? (sceneUpdates.native_bypass ?? {})
            : {},
          current.current?.control?.native_bypass_defaults ?? [],
        ),
      { keepScene: true },
    );
  }
  /** One confirmed control command against the latest confirmed state. */
  async function setControl(
    target: RigControl['target'],
    value: number,
    promote = true,
  ) {
    const cursor = current.current?.control;
    return (
      !!cursor &&
      !!(await command(
        {
          kind: 'control',
          command: {
            session: cursor.session,
            expected_revision: cursor.revision,
            target,
            value,
          },
        },
        promote,
      ))
    );
  }
  /** Apply one gesture’s related controls before promoting a read-only preset copy. */
  async function setControlsTogether(
    values: readonly (readonly [RigControl['target'], number])[],
    messages: { restored: string; partial: string },
    hold = true,
  ) {
    if (!hold) await commandIdle();
    const opening = current.current?.control;
    if (!opening || sending.current) return false;
    const sameSession = () => {
      const cursor = current.current?.control;
      return (
        cursor?.session === opening.session &&
        cursor.source_revision === opening.source_revision
      );
    };
    if (hold) setBusy(true);
    try {
      const result = await applyTogether(
        values,
        (target) =>
          current.current?.control?.controls.find(
            (c) => JSON.stringify(c.target) === JSON.stringify(target),
          )?.value,
        (target, value) =>
          sameSession()
            ? setControl(target, value, false)
            : Promise.resolve(false),
      );
      if (result === 'applied') {
        if (current.current && sameSession())
          await promoteMixedEdit(current.current);
        return true;
      }
      if (result === 'restored') setError(messages.restored);
      else if (result === 'partial') setError(messages.partial);
      return false;
    } catch (cause) {
      if (alive.current) setError(friendlyError(cause, 'update the rig'));
      return false;
    } finally {
      if (alive.current && hold) setBusy(false);
    }
  }
  /** Waits for the command being sent, so a quick second one is not lost. */
  async function commandIdle() {
    for (
      let i = 0;
      i < 150 && alive.current && (sending.current || requesting.current);
      i++
    )
      await new Promise((resolve) => window.setTimeout(resolve, 20));
  }
  /**
   * Sets a path's two sides. The mixer stays open meanwhile: moves made while
   * one is being sent wait their turn, the latest value of each side first.
   */
  const setPathSides = (values: [RigControl['target'], number][]) => {
    const session = current.current?.control?.session;
    if (pathMoves.current.session !== session)
      pathMoves.current = { session, values: new Map(), run: null };
    const moves = pathMoves.current;
    for (const move of values) moves.values.set(JSON.stringify(move[0]), move);
    const send = async () => {
      try {
        while (
          moves.values.size &&
          alive.current &&
          current.current?.control?.session === session
        ) {
          const next = [...moves.values.values()];
          moves.values.clear();
          await setControlsTogether(
            next,
            {
              restored:
                'That path change did not go through, so the path is back as it was. Try again.',
              partial:
                'That path change went through on one side only. Check the path’s level and pan, then try again.',
            },
            false,
          );
        }
      } finally {
        moves.run = null;
      }
    };
    return (moves.run ??= send());
  };
  /**
   * Recalls a scene; a drafted update then replaces its saved snapshot live.
   * The engine recalls what the saved preset holds, so the drafted levels and
   * effect settings follow as ordinary control commands, without a ramp.
   */
  async function recallScene(scene: string) {
    wantedScene.current = scene;
    // The recall being sent picks up the latest choice when it is done.
    if (recallingScene.current) return;
    recallingScene.current = true;
    try {
      while (wantedScene.current !== null && alive.current) {
        const next: string = wantedScene.current;
        await commandIdle();
        if (wantedScene.current === next) wantedScene.current = null;
        else continue;
        await recallOneScene(next);
      }
    } finally {
      recallingScene.current = false;
    }
  }
  async function recallOneScene(scene: string) {
    const control = current.current?.control;
    if (!control) return;
    // Choosing the scene that plays puts its own values back.
    if (turned.current?.scene === scene) turned.current = null;
    else if (turned.current) {
      readTurned(turned.current, control.controls);
      keepTurnedKnobs();
    }
    const sceneUpdates = latestUpdates.current;
    const preview =
      sceneUpdates?.session === control.session
        ? sceneUpdates.native_bypass?.[scene]
        : undefined;
    if (!canPreviewNativeBypass(preview, control.native_bypass_armed)) {
      setError(
        'Save scenes to prepare the new capture blocks before playing this draft.',
      );
      return;
    }
    const recalled = await command({
      kind: 'scene',
      command: {
        session: control.session,
        expected_revision: control.revision,
        scene,
        ...(preview?.length ? { native_bypass_preview: preview } : {}),
      },
    });
    const drafted = sceneUpdates?.session === control.session;
    const gains = (drafted && sceneUpdates.gains[scene]) || [];
    const controls = (drafted && sceneUpdates.controls?.[scene]) || [];
    const bypass = (drafted && sceneUpdates.bypass?.[scene]) || [];
    const native = (drafted && sceneUpdates.native_controls?.[scene]) || [];
    if (
      !recalled ||
      !(gains.length || controls.length || bypass.length || native.length)
    )
      return;
    const pending = current.current?.control?.branch_sleep;
    if (pending?.requested_scene && pending.active_scene !== scene) {
      // Additional controls apply to the active scene. Wait for the device
      // to finish priming and stop if another viewer selects a different scene.
      let confirmed = false;
      for (let i = 0; i < 50 && alive.current; i++) {
        await new Promise((resolve) => window.setTimeout(resolve, 100));
        const state = await rigAudioState().catch(() => null);
        if (!state?.control || state.control.session !== control.session) break;
        accept(state);
        const branch = state.control.branch_sleep;
        if (branch?.active_scene === scene && !branch.requested_scene) {
          confirmed = true;
          break;
        }
        if (branch?.requested_scene !== scene) break;
      }
      if (!confirmed) {
        setError(
          'The device has not confirmed this scene. Your additional draft settings are still available.',
        );
        return;
      }
    }
    // Once a drafted value is applied the mix no longer equals the saved scene,
    // so the engine stops naming it: remember which scene is being heard.
    setSceneDraft({ session: control.session, scene });
    const targets: [RigControl['target'], number][] = [
      ...gains.map((gain): [RigControl['target'], number] => [
        { kind: 'merge', node: gain.node, port: gain.port },
        gain.value,
      ]),
      ...controls.map((c): [RigControl['target'], number] => [
        { kind: 'lv2', node: c.node, symbol: c.symbol },
        c.value,
      ]),
      ...bypass.map((b): [RigControl['target'], number] => [
        { kind: 'bypass', node: b.node },
        b.value ? 1 : 0,
      ]),
      ...native.map((c): [RigControl['target'], number] => [
        { kind: 'native', node: c.node, parameter: c.parameter },
        c.value,
      ]),
    ];
    for (const [target, value] of targets) {
      const cursor = current.current?.control;
      // Another preset took over while the drafted values were going out.
      if (!cursor || cursor.session !== control.session) return;
      // So did a later tap on another scene.
      if (wantedScene.current !== null) return;
      const live = cursor.controls.find(
        (c) =>
          c.target.kind === target.kind &&
          'node' in c.target &&
          'node' in target &&
          c.target.node === target.node &&
          (c.target.kind === 'merge'
            ? target.kind === 'merge' && c.target.port === target.port
            : c.target.kind === 'bypass' ||
              (c.target.kind === 'native' &&
                target.kind === 'native' &&
                c.target.parameter === target.parameter) ||
              (c.target.kind === 'lv2' &&
                target.kind === 'lv2' &&
                c.target.symbol === target.symbol)),
      );
      // A setting the sounding rig does not have is left to Save to report.
      if (!live || Math.abs(live.value - value) <= 0.0001) continue;
      if (!(await setControl(target, value))) return;
    }
  }
  /** Any preset from the picker: scene presets stay here, TONE3000 ones hand over. */
  async function choose(choice: PresetChoice, confirmed = false) {
    const { changed, draftCount } = view!;
    const opening = current.current;
    if (
      requesting.current ||
      sending.current ||
      !connected ||
      readError ||
      editing ||
      busy ||
      edit ||
      picker ||
      eqBusy ||
      awaitingControl
    )
      return;
    if (
      choice.kind === 'scenes' &&
      choice.revision === opening?.configured?.revision &&
      opening.phase === 'running'
    )
      return;
    if (
      performing &&
      opening?.phase === 'running' &&
      opening.control?.prepared?.length &&
      (choice.kind !== 'scenes' ||
        !readyRevisions(opening).includes(choice.revision))
    ) {
      setError(
        'This preset is not ready. In Gapless Bank, plan the next restart and choose an extra Library preset.',
      );
      return;
    }
    const working =
      !!copyOnEdit && copyOnEdit.copy === opening?.configured?.revision;
    const ask = !confirmed && !autoDiscard();
    // Another saved scene of this preset is not an edit to lose.
    const reviewColdStart =
      ask &&
      !performing &&
      // An edit kept with another scene would be lost too.
      (draftCount > 0 || (changed && !opening?.control?.matches_saved_scene));
    // Opening a native preset also replaces the playing mixed session.
    if (ask && (working || (reviewColdStart && choice.kind === 'tone3000'))) {
      setDiscarding(choice);
      return;
    }
    // On stage a preset change discards unsaved edits without asking, as a
    // modeller does; the editor asks first.
    if (
      reviewColdStart &&
      discardsSceneEdits(choice, {
        revision,
        modified: !!changed || draftCount > 0,
        ready: opening ? readyRevisions(opening) : [],
      })
    ) {
      setDiscarding(choice);
      return;
    }
    setDiscarding(null);
    requesting.current = true;
    generation.current++;
    setRequestedPreset(choice);
    setError('');
    // Fetch the new rig's document while the device switches, so it is ready
    // the moment the new revision is reported.
    if (choice.kind === 'scenes' && opening && !working)
      timing.start(opening, choice.revision, 'picker');
    let confirmedRig: RigAudioState | undefined;
    try {
      if (working) {
        if (!(await resolveMixedCopy(false))) return;
        if (choice.kind === 'scenes' && current.current)
          timing.start(current.current, choice.revision, 'picker');
      }
      // Start the device request before competing for a connection or
      // parsing the graph. A failed drawing never blocks the audio request.
      const playback = playChoice(
        choice,
        performing && opening?.control?.prepared?.length
          ? () =>
              setError(
                'The prepared group changed. Check Gapless Bank before switching.',
              )
          : reviewColdStart
            ? () => setDiscarding(choice)
            : undefined,
      );
      if (choice.kind === 'scenes')
        void loadDocument(choice.revision).catch(() => {});
      confirmedRig = await playback;
    } catch (cause) {
      if (choice.kind === 'scenes') timing.failed('request-failed');
      if (alive.current) setError(friendlyError(cause, 'change the preset'));
    } finally {
      // The validated response is the device's readback. A lost reply or
      // engine handoff still needs a fresh read, never a repeated command.
      try {
        if (alive.current) {
          const next = confirmedRig ?? (await rigAudioState());
          accept(next);
          if (alive.current) setReadFailure(undefined);
        }
      } catch (cause) {
        if (choice.kind === 'scenes') timing.failed('readback-failed');
        if (alive.current)
          setReadFailure({
            message: friendlyError(cause, 'confirm the playing preset'),
            offline: false,
          });
      } finally {
        requesting.current = false;
        if (alive.current) setRequestedPreset(null);
      }
    }
  }
  /** The stage view: scene pads and effect switches, nothing to edit. */
  const { on: performing } = usePerform();
  const setPerforming = (on: boolean) => setPerform({ on });
  const [unsaved, setUnsaved] = useState<(() => Promise<void>) | null>(null);
  /** This tab's Undo and Redo through the revisions its edits published. */
  const [history, setHistory] = useState<RigHistory | null>(readHistory);
  useEffect(() => {
    try {
      if (history) sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history));
      else sessionStorage.removeItem(HISTORY_KEY);
    } catch {
      /* storage unavailable: the history lives only in this page */
    }
  }, [history]);
  /** The exact manifest each revision was published with, so stepping back
   * gives the same revision rather than a re-encoded copy of it. */
  const publishedJson = useRef(new Map<string, string>());
  /** Undo or Redo waiting for the player to accept losing unsaved changes. */
  const [stepping, setStepping] = useState<-1 | 1 | null>(null);
  /** A block the Delete key just removed, offered back with Undo for a while. */
  const [removedNote, setRemovedNote] = useState<{
    label: string;
    /** The revision the block was removed from. */
    before: string;
  } | null>(null);
  const loadingSound = state?.phase === 'starting';
  useEffect(() => {
    // Loading the edited sound can outlast the message, so count from its end.
    if (!removedNote || loadingSound) return;
    const timer = setTimeout(() => setRemovedNote(null), 10000);
    return () => clearTimeout(timer);
  }, [removedNote, loadingSound]);
  /** Build the next working revision from the confirmed sound, then play it. */
  function rebuild(
    make: (context: {
      opened: RigDocument;
      plugins: Lv2Plugin[];
      live: Record<string, Record<string, number>>;
      name: string;
      profile: string;
    }) => RigPublish,
    {
      discoverPlugins = true,
      keepLiveSound = false,
      keepScene = false,
    }: {
      discoverPlugins?: boolean;
      keepLiveSound?: boolean;
      keepScene?: boolean;
    } = {},
  ) {
    const run = async () => {
      const opened = matching;
      const opening = current.current;
      if (
        !opened ||
        requesting.current ||
        !sameEditableRig(state, opening) ||
        !opening ||
        opening.configured?.revision !== opened.revision ||
        editing ||
        sending.current
      )
        return;
      clearEdit();
      // A later edit means Undo would no longer step back over the Delete.
      setRemovedNote(null);
      setEditing(true);
      setApplying(true);
      generation.current++;
      sending.current = true;
      setError('');
      try {
        const rate = opening.configured?.stream.input.sample_rate ?? 48000;
        const live: Record<string, Record<string, number>> = {};
        for (const c of opening.control?.controls ?? [])
          if (c.target.kind === 'lv2')
            (live[c.target.node] ??= {})[c.target.symbol] = c.value;
        const [plugins, library, catalog] = await Promise.all([
          discoverPlugins ? installedLv2(rate) : [],
          rigLibrary(),
          libraryCatalog(),
        ]);
        const listed = catalog.items.find(
          (i) => i.kind === 'rig' && i.id === opened.revision,
        );
        const origin = listed?.origin ?? sourceOrigin;
        const workingSource =
          listed?.working_of ??
          (copyOnEdit?.copy === opened.revision ? copyOnEdit.source : null);
        const firstEdit = !workingSource;
        const name = listed?.name ?? opened.manifest.name;
        const before =
          keepLiveSound && opening.control?.modified
            ? await loadDocument(
                await exportWorkingRig(opening, opened.manifest.name),
              )
            : opened;
        const request = make({
          opened: before,
          plugins,
          live,
          name,
          profile: library.native_profile,
        });
        const manifest = JSON.parse(
          request.manifest_json,
        ) as RigDocument['manifest'];
        if (keepScene) retainActiveScene(manifest, opening.control?.scene);
        if (keepLiveSound) {
          const scenes = readScenes(manifest);
          if (scenes && opening.control?.scene)
            writeScenes(manifest, {
              ...scenes,
              initial_scene: opening.control.scene,
            });
          // Reconnecting a block keeps its confirmed bypass state.
          const previous = new Map(
            before.manifest.oxidal?.graph.nodes.map((n) => [n.id, n]),
          );
          for (const node of manifest.oxidal?.graph.nodes ?? []) {
            const old = previous.get(node.id);
            if (old?.kind === node.kind && old.bypassed != null)
              node.bypassed = old.bypassed;
          }
        }
        if (firstEdit) {
          manifest.id = crypto.randomUUID();
          manifest.extensions['urn:oxidal:authoring'] = {
            ...(manifest.extensions['urn:oxidal:authoring'] ?? {}),
            origin: 'mine',
          };
        }
        request.manifest_json = JSON.stringify(manifest);
        request.source = { kind: 'rig', id: opened.revision };
        // The first edit of any saved preset makes a working copy. The source
        // stays in place until the player explicitly saves the new preset.
        if (firstEdit) request.working = true;
        const published = await publishRig(request);
        if (!request.prepare_sleep_branches)
          publishedJson.current.set(published.revision, request.manifest_json);
        // Keep the current canvas visible during preparation, then install the
        // new document and readback together. Select an inserted block immediately.
        await loadDocument(published.revision);
        const previousIds = new Set(
          opened.manifest.oxidal?.graph.nodes.map((n) => n.id),
        );
        const added = published.manifest.oxidal?.graph.nodes.find(
          (n) =>
            !previousIds.has(n.id) &&
            (n.kind === 'lv2' || n.kind === 'tone3000'),
        );
        await settleRevision(published.revision);
        const next = await rigAudioState();
        setHistory((h) =>
          recordEdit(
            h,
            {
              preset: manifest.id,
              from: opened.revision,
              before: before.revision,
              to: published.revision,
            },
            (focus && firstEdit && origin === 'mine') ||
              (!firstEdit &&
                origin === 'mine' &&
                manifest.id === opened.manifest.id),
          ),
        );
        setDocument(published);
        setSelection({
          revision: published.revision,
          node: added?.id ?? view?.selected?.id ?? '',
        });
        accept(next);
        setCopyOnEdit({
          copy: published.revision,
          source: workingSource ?? opened.revision,
          sourceKind: workingSource ? copyOnEdit?.sourceKind : undefined,
          sourceName: workingSource
            ? (copyOnEdit?.sourceName ?? listed?.name ?? opened.manifest.name)
            : (listed?.name ?? opened.manifest.name),
        });
      } catch (cause) {
        if (alive.current)
          failEdit(cause, 'change the preset', () => void run());
      } finally {
        generation.current++;
        sending.current = false;
        if (alive.current) setEditing(false);
      }
    };
    if (!keepLiveSound && view?.changed) setUnsaved(() => run);
    else return run();
  }
  const undoTarget = historyTarget(history, revision, -1);
  const redoTarget = historyTarget(history, revision, 1);
  const nativeRows = state?.control?.authoring;
  const selectedNativeHistory =
    selection?.revision === revision && selection?.node
      ? nativeRows?.find((row) => row.node === selection.node)
      : nativeRows?.length === 1
        ? nativeRows[0]
        : undefined;
  function historyCommand(step: -1 | 1) {
    if (state?.phase !== 'running' || !state.control) return;
    if (focus)
      return nativeStep(
        native,
        state.control,
        step,
        selectedNativeHistory?.node,
      );
    if (
      !selectedNativeHistory ||
      selectedNativeHistory.status.gesture ||
      !(step < 0
        ? selectedNativeHistory.status.can_undo
        : selectedNativeHistory.status.can_redo)
    )
      return;
    return {
      session: state.control.session,
      expected_revision: state.control.revision,
      node: selectedNativeHistory.node,
      action: { kind: step < 0 ? ('undo' as const) : ('redo' as const) },
    };
  }
  /**
   * Undo (-1) or Redo (1): republishes the earlier or later revision with the
   * playing one as its source, so it takes the playing one's place in the
   * library and its MIDI assignments and Keep ready move with it; then plays
   * it. Changes made since the last edit and not saved are not carried, so
   * the player confirms first (`confirmed`).
   */
  function stepHistory(step: -1 | 1, confirmed = false) {
    const target = step < 0 ? undoTarget : redoTarget;
    const edit = historyCommand(step);
    if (!confirmed && edit && state)
      return command(
        { kind: 'authoring', command: edit },
        true,
        focus ? state : undefined,
        step,
      );
    const opened = matching;
    if (
      !target ||
      !opened ||
      editing ||
      requesting.current ||
      !sameEditableRig(state, current.current)
    )
      return;
    setStepping(null);
    if (!confirmed && view?.changed) {
      setStepping(step);
      return;
    }
    const run = async () => {
      clearEdit();
      setEditing(true);
      setApplying(true);
      setError('');
      try {
        const earlier = await rigDocument(target);
        // First undo can cross from a working copy to the saved original.
        // Keep the copy's identity so its source and set entries stay intact.
        const restoreCopy = earlier.manifest.id !== opened.manifest.id;
        if (
          restoreCopy &&
          (!history ||
            history.preset !== opened.manifest.id ||
            copyOnEdit?.copy !== opened.revision ||
            step !== -1 ||
            history.at !== 1)
        )
          throw new Error('This change belongs to another preset.');
        const manifest_json = restoreCopy
          ? JSON.stringify({ ...earlier.manifest, id: opened.manifest.id })
          : (publishedJson.current.get(target) ??
            JSON.stringify(earlier.manifest));
        const published = await publishRig({
          manifest_json,
          resources: Object.fromEntries(
            earlier.manifest.resources.map((r) => [
              r.id,
              { kind: 'bundle', revision: target, resource: r.id },
            ]),
          ),
          source: { kind: 'rig', id: opened.revision },
        });
        publishedJson.current.set(published.revision, manifest_json);
        await loadDocument(published.revision);
        await settleRevision(published.revision);
        const next = await rigAudioState();
        if (copyOnEdit?.copy === opened.revision)
          setCopyOnEdit({ ...copyOnEdit, copy: published.revision });
        setHistory((h) =>
          h && h.revisions[h.at] === opened.revision
            ? afterStep(h, step, published.revision)
            : h,
        );
        setDocument(published);
        // Keep the same block selected, as an edit does, when it still exists.
        if (view?.selected?.id)
          setSelection({
            revision: published.revision,
            node: view.selected.id,
          });
        accept(next);
      } catch (cause) {
        if (alive.current)
          failEdit(
            cause,
            step < 0 ? 'undo the change' : 'redo the change',
            () => void run(),
          );
      } finally {
        if (alive.current) setEditing(false);
      }
    };
    return run();
  }
  /** Rebuilds this preset with a change to its chain of blocks. A preset
   * with scene lanes keeps its scenes and edits inside them. */
  function editChain(change: (route: Route) => Route) {
    return rebuild(
      ({ opened, plugins, live, name, profile }) => {
        const route = change(readRoute(opened, plugins, live));
        return sceneTones(opened.manifest).length
          ? buildSceneRoute(opened, route, name)
          : keepScenes(
              opened,
              buildRoute(opened.manifest.id, name, route, profile),
            );
      },
      { keepLiveSound: true },
    );
  }
  function removeBlock(id: string) {
    if (view?.sceneMixRouting)
      return rebuild(
        ({ opened, name }) => removeInSceneMixRoute(opened, id, name),
        { discoverPlugins: false, keepLiveSound: true },
      );
    return editChain((route) => routeRemove(route, id));
  }
  /** An empty rig takes these presets as scenes: one plays at a time, each
   * scene takes its preset's name. */
  function addScenes(effects: DraftEffect[]) {
    return rebuild(
      ({ opened, name, profile }) =>
        sceneRig(opened.manifest.id, name, effects, profile),
      { discoverPlugins: false },
    );
  }
  /** Delete key: removes the block, then offers it back with Undo. */
  async function deleteBlock(id: string, label: string) {
    setRemovedNote(null);
    const before = current.current?.configured?.revision;
    await removeBlock(id);
    if (
      alive.current &&
      before &&
      current.current?.configured?.revision !== before
    )
      setRemovedNote({ label, before });
  }
  /**
   * Undo the last Delete: the preset as it was before, put back as the next
   * version. It does not need the edit history, which a first edit of a
   * factory sound does not keep.
   */
  async function undoRemoved() {
    const note = removedNote;
    setRemovedNote(null);
    if (!note) return;
    try {
      const earlier = await loadDocument(note.before);
      await rebuild(
        ({ opened, name }) => ({
          manifest_json: JSON.stringify({
            ...earlier.manifest,
            id: opened.manifest.id,
            name,
          }),
          resources: Object.fromEntries(
            earlier.manifest.resources.map((resource) => [
              resource.id,
              {
                kind: 'bundle',
                revision: earlier.revision,
                resource: resource.id,
              },
            ]),
          ),
        }),
        { discoverPlugins: false, keepLiveSound: true },
      );
    } catch (cause) {
      if (alive.current) setError(friendlyError(cause, 'bring the block back'));
    }
  }
  /** Insert from any Rig surface using the same connection and apply path. */
  function insertBlock(
    at: RouteAt,
    effect: DraftEffect | DraftEffect[],
    parallel = false,
  ) {
    if (view?.sceneMixRouting)
      return rebuild(
        ({ opened, live, name, profile }) =>
          insertInSceneMixRoute(
            opened,
            at,
            effect,
            parallel,
            live,
            name,
            profile,
            current.current?.control?.scene,
          ),
        { discoverPlugins: false, keepLiveSound: true },
      );
    return editChain((route) =>
      Array.isArray(effect)
        ? routeInsertPresets(route, at, effect)
        : parallel
          ? routeSplitAt(route, at, effect)
          : routeInsertAt(route, at, effect),
    );
  }
  /** Move ◀ / Move ▶: one place, stepping into or out of splits. */
  function shift(id: string, step: -1 | 1) {
    return editChain((route) => routeStep(route, id, step));
  }
  /** ▲ Path / Path ▼: the same place on the path above or below. */
  function shiftPath(id: string, step: -1 | 1) {
    return editChain((route) => routePathStep(route, id, step));
  }
  /** Clears the selected block: the block sheet closes. */
  function clearSelection() {
    if (!revision) return;
    const cleared = { revision, node: '' };
    setSelection(cleared);
    try {
      sessionStorage.setItem('oxidal.mixed.selection', JSON.stringify(cleared));
    } catch {
      /* browsing preferences are optional */
    }
  }
  async function switchPrepared(revision: string) {
    const cursor = current.current;
    if (!cursor?.control || !cursor.configured) return;
    await command({
      kind: 'switch',
      command: {
        session: cursor.control.session,
        expected_revision: cursor.control.revision,
        revision,
        fade_frames: Math.max(
          2,
          Math.round(cursor.configured.stream.input.sample_rate / 100),
        ),
      },
    });
  }
  function open(control: RigControl) {
    if (
      !current.current?.control ||
      queue.current ||
      sending.current ||
      requesting.current ||
      !matching ||
      !samePlayingRig(state, current.current)
    )
      return;
    let cursor = current.current;
    const opening = control.value;
    latest.current = opening;
    noteTurned(control.target, opening);
    setEdit({ control, value: opening });
    setError('');
    const target = control.target;
    const native =
      target.kind === 'native' &&
      cursor.control?.authoring?.some((r) => r.node === target.node)
        ? target
        : null;
    const token = crypto.randomUUID();
    const ready = native
      ? rigAudioCommand(cursor, {
          kind: 'authoring',
          command: {
            session: cursor.control!.session,
            expected_revision: cursor.control!.revision,
            node: native.node,
            action: {
              kind: 'gesture',
              edit: {
                phase: 'begin',
                owner: 'mixed',
                token,
                target: native.parameter,
              },
            },
          },
        }).then((next) => {
          if (
            !samePlayingRig(cursor, current.current) ||
            !samePlayingRig(cursor, next)
          )
            throw new Error('Sounding controls changed');
          cursor = next;
          accept(next);
        })
      : Promise.resolve();
    void ready.catch((cause) => {
      if (alive.current) setError(friendlyError(cause, 'update the rig'));
    });
    queue.current = new EditQueue<RigAudioState>(
      'mixed',
      token,
      ready,
      async (e) => {
        if (
          !cursor.control ||
          requesting.current ||
          !samePlayingRig(cursor, current.current) ||
          cursor.control.scene !== current.current?.control?.scene
        )
          throw new Error('Sounding controls changed');
        const value = e.phase === 'cancel' ? opening : e.value;
        if (
          (!native || e.phase === 'preview') &&
          cursor.control?.controls.find((c) => key(c) === key(control))
            ?.value === value
        )
          return cursor;
        generation.current++;
        sending.current = true;
        try {
          cursor = native
            ? await rigAudioCommand(cursor, {
                kind: 'authoring',
                command: {
                  session: cursor.control.session,
                  expected_revision: cursor.control.revision,
                  node: native.node,
                  action: { kind: 'gesture', edit: e },
                },
              })
            : await rigAudioCommand(cursor, {
                kind: 'control',
                command: {
                  session: cursor.control.session,
                  expected_revision: cursor.control.revision,
                  target: control.target,
                  value,
                },
              });
          return cursor;
        } finally {
          sending.current = false;
        }
      },
      accept,
      (e) => {
        if (alive.current) setError(friendlyError(e, 'update the rig'));
      },
    );
  }
  async function finish(cancel: boolean) {
    const pending = queue.current;
    if (!pending) return;
    setBusy(true);
    try {
      if (cancel) await pending.cancel();
      else {
        await pending.finish(latest.current);
        if (current.current && samePlayingRig(state, current.current))
          await promoteMixedEdit(current.current);
      }
    } catch (e) {
      if (alive.current) setError(friendlyError(e, 'update the rig'));
    } finally {
      queue.current = null;
      if (alive.current) {
        setEdit(null);
        setBusy(false);
      }
    }
  }
  // The chain's blocks read from the saved files, so it can be drawn before
  // the engine reports it and while audio is stopped.
  const fileBlocks = usePresetBlocks(matching);
  const modelInput =
    !state ||
    state.phase === 'unavailable' ||
    !state.configured ||
    (otherPlaying && state.phase !== 'running')
      ? null
      : {
          state,
          connected,
          matching,
          revision,
          selection,
          nativeSelection,
          busy,
          eqBusy,
          readError,
          edit,
          saveOpening,
          copyOnEdit,
          sceneDraft,
          sceneUpdates,
          gears,
          narrow,
          switching,
          applying: editing || applying,
          protect: protectedMode,
          fileBlocks,
        };
  function withSelection(model: ReturnType<typeof mixedRigViewModel>) {
    return {
      ...model,
      selectedSheet: model.selectedSheet && {
        ...model.selectedSheet,
        onClose: clearSelection,
      },
    };
  }
  const view = modelInput && withSelection(mixedRigViewModel(modelInput));
  const graphReady = !!view?.canvasRoute && !view.performSwitching;
  const graphSession = state?.control?.session;
  useEffect(() => {
    if (graphReady && graphSession && revision && connected && !readError)
      timing.committed(revision, graphSession);
  }, [timing, graphReady, graphSession, revision, connected, readError]);
  function viewForBlock(node: string, block: string) {
    if (!revision || !modelInput || !matching) return null;
    const model = mixedRigViewModel({
      ...modelInput,
      selection: { revision, node },
      nativeSelection: block ? { node, target: block } : null,
    });
    if (model.selected?.id !== node) return null;
    if (
      block &&
      (model.selected.kind !== 'tone3000' ||
        (model.eqBlock?.block_id !== block &&
          !model
            .nativeTiles(model.selected)
            .some(
              (tile) => !tile.empty && tile.id === laneBlockId(node, block),
            )))
    )
      return null;
    return withSelection(model);
  }
  // A move, an added block or any other chain edit saves a revised preset
  // and plays it. While the device swaps them it can briefly report no
  // preset; the Rig keeps showing the chain it had, so nothing is redrawn
  // from scratch and the panel keeps its place. The bar says it is applying.
  const lastView = useRef<typeof view>(null);
  if (view && view.canvasRoute) lastView.current = view;
  const shownView =
    (!view || !view.canvasRoute) && (editing || applying)
      ? lastView.current
      : view;
  function openSave(opening: RigAudioState) {
    if (!matching) return;
    const shown = displayName ?? matching.manifest.name;
    // A preset already in Mine is saved as a second preset: name it apart.
    setName(
      copyOnEdit
        ? `${copyOnEdit.sourceName} copy`
        : sourceOrigin === 'mine'
          ? `${shown} copy`
          : shown,
    );
    setSaveOpening(opening);
    setError('');
  }
  async function saveCopy(target?: VersionTarget) {
    const cursor = current.current;
    if (
      !cursor ||
      !saveOpening ||
      !samePreset(saveOpening, cursor, copyOnEdit)
    ) {
      setError('The rig changed. Close and reopen Save copy.');
      return;
    }
    if (copyOnEdit) {
      if (await resolveMixedCopy(true, name)) setSaveOpening(null);
      return;
    }
    if (
      await command(
        target
          ? { kind: 'save_version', name: name.trim(), target }
          : { kind: 'save', name: name.trim() },
      )
    )
      setSaveOpening(null);
  }
  /**
   * Save a copy (`keep`, named `name`) puts the working copy in Mine; Discard
   * plays the preset it was made from again and removes the working copy.
   */
  async function resolveMixedCopy(keep: boolean, name?: string) {
    const copy = copyOnEdit;
    if (
      !copy ||
      busy ||
      resolvingCopy.current ||
      sending.current ||
      copy.copy !== current.current?.configured?.revision
    )
      return false;
    if (keep) {
      setBusy(true);
      setError('');
      try {
        let revision = copy.copy;
        const opening = current.current;
        if (
          opening?.configured?.revision === revision &&
          opening.control?.modified
        ) {
          revision = await exportWorkingRig(
            opening,
            matching?.manifest.name ?? copy.sourceName,
          );
          await playScenes(revision);
          setCopyOnEdit({ ...copy, copy: revision });
        }
        const catalog = await libraryCatalog();
        await libraryCatalog({
          expected_revision: catalog.revision,
          entry_kind: 'rig',
          id: revision,
          action: { kind: 'keep', name: name?.trim() || null },
        });
        setCopyOnEdit(null);
        return true;
      } catch (cause) {
        setError(friendlyError(cause, 'save the copy'));
        return false;
      } finally {
        if (alive.current) setBusy(false);
      }
    }
    setBusy(true);
    resolvingCopy.current = true;
    setError('');
    let sourceRestored = false;
    try {
      if (copy.sourceKind)
        await playSavedTone3000(copy.source, copy.sourceKind === 'owned');
      else await playScenes(copy.source);
      sourceRestored = true;
      accept(await rigAudioState());
      const preview = await removalPreview({
        entry_kind: 'rig',
        id: copy.copy,
      });
      if (preview.blocked)
        throw new Error(
          `The automatic copy could not be discarded: ${preview.blocked}`,
        );
      await removePreset({
        entry_kind: 'rig',
        id: copy.copy,
        expected_preview: preview.token,
        delete_models: false,
      });
      setCopyOnEdit(null);
      setHistory((h) => (h?.revisions.includes(copy.copy) ? null : h));
      return true;
    } catch (cause) {
      if (!sourceRestored && copy.sourceKind) {
        await playScenes(copy.copy).catch(() => undefined);
      }
      setError(
        sourceRestored
          ? `${copy.sourceName} is playing again, but the edited copy could not be removed: ${errorDetails(cause)}`
          : friendlyError(cause, 'return to the saved preset'),
      );
      if (sourceRestored) setCopyOnEdit(null);
      return false;
    } finally {
      resolvingCopy.current = false;
      if (alive.current) setBusy(false);
    }
  }
  /** Opening the chooser leaves the chain untouched; selection applies the move. */
  function addBefore(tileId: string) {
    const { laneTarget } = view!;
    const at = laneTarget(tileId);
    const control = current.current?.control;
    if (!at?.block || !control) return;
    const status = control.authoring?.find((r) => r.node === at.node)?.status;
    const lane = (['left', 'right'] as const).find((l) =>
      status?.layout[l].some((b) => b.id === at.block),
    );
    if (!status || !lane) return;
    const blocks = status.layout[lane];
    const slots = new Set(
      control.slots
        ?.find((row) => row.node === at.node)
        ?.slots.map((slot) => slot.target),
    );
    const free = blocks.find((b) => b.insert && slots.has(b.id))?.id;
    if (!free) {
      setError(
        'This TONE3000 chain has no free position. Remove a block from it first.',
      );
      return;
    }
    const ids = blocks.map((b) => b.id);
    const rest = ids.filter((id) => id !== free);
    const place = rest.indexOf(at.block);
    const order = [...rest.slice(0, place), free, ...rest.slice(place)];
    setLaneSlot({
      node: at.node,
      target: free,
      opening: current.current ?? undefined,
      reorder:
        order.join() === ids.join() ? undefined : { lane, block_ids: order },
    });
  }
  /** A dragged block dropped on a gap, in its own path or another. */
  function dropBlock(id: string, at: RouteAt) {
    if (view?.sceneMixRouting) {
      const from = routeAfter(view.fullRoute, id);
      if (
        !from ||
        (from.split === at.split &&
          from.path === at.path &&
          (at.index === from.index || at.index === from.index - 1))
      )
        return;
      void rebuild(
        ({ opened, live, name }) =>
          moveInSceneMixRoute(opened, id, at, live, name),
        { discoverPlugins: false, keepLiveSound: true },
      );
      return;
    }
    void editChain((route) => routeMoveTo(route, id, at));
  }
  function selectLaneTile(laneBlock: string) {
    const { laneTarget } = view!;
    const at = laneTarget(laneBlock);
    if (!revision || !at) return;
    const chosen = { revision, node: at.node };
    setSelection(chosen);
    try {
      sessionStorage.setItem('oxidal.mixed.selection', JSON.stringify(chosen));
    } catch {
      /* browsing preferences are optional */
    }
    if (at.block) setNativeSelection({ node: at.node, target: at.block });
  }
  function switchTile(tile: string) {
    const { laneTarget, holdOf, nativeSwitch, describeNode, nodes } = view!;
    const at = laneTarget(tile);
    const control = current.current?.control;
    if (!at || !control) return;
    const hold = holdOf(at.node);
    const toggle = hold ?? (at.block ? nativeSwitch(at.node, at.block) : null);
    const node = nodes.find((n) => n.id === at.node);
    const power = toggle ?? (node && describeNode(node).power);
    if (!power) return;
    const { target } = power;
    const value = power.value === power.minimum ? power.maximum : power.minimum;
    void command({
      kind: 'control',
      command: {
        session: control.session,
        expected_revision: control.revision,
        target,
        value,
      },
    });
  }
  return {
    displayName,
    view: shownView,
    viewForBlock,
    awaitingControl,
    requestedPreset,
    documentError,
    retryDocument,
    sourceOrigin,
    connected,
    revision,
    matching,
    picker,
    setPicker,
    adding,
    setAdding,
    laneSlot,
    setLaneSlot,
    insertion,
    setInsertion,
    busy,
    setBusy,
    actionsOpen,
    setActionsOpen,
    routingSplit,
    setRoutingSplit,
    switching,
    discarding,
    setDiscarding,
    discardOpening,
    setDiscardOpening,
    eqBusy,
    setEqBusy,
    setNativeSelection,
    error,
    setError,
    editFailure,
    clearEdit,
    readError,
    readOffline: !!readFailure?.offline,
    name,
    setName,
    openSave,
    saveOpening,
    setSaveOpening,
    setSceneDraft,
    sceneUpdates,
    setSceneUpdates,
    sceneSharing: {
      conflict: draftConflict,
      retry: async () => {
        const remote = await sharedSceneDraft();
        if (!remote) return;
        draftRevision.current = remote.revision;
        remoteDraft.current = (remote.draft as SceneDraft | null) ?? null;
        draftConflictRef.current = false;
        setDraftConflict(false);
        setError('');
        await pushDraft(sceneUpdates);
      },
      discard: () => {
        draftConflictRef.current = false;
        setDraftConflict(false);
        draftFromDevice.current = true;
        setSceneUpdates(remoteDraft.current);
        setError('');
      },
    },
    namingScene,
    setNamingScene,
    saveReview,
    setSaveReview,
    copyOnEdit,
    edit,
    setEdit,
    current,
    alive,
    sending,
    generation,
    queue,
    latest,
    accept,
    command,
    saveScenes,
    setPathSides,
    setControlsTogether,
    recallScene,
    choose,
    // Locked and saying "Applying the change…" until the new version plays.
    editing: editing || applying,
    performing,
    setPerforming,
    unsaved,
    setUnsaved,
    savedNodes:
      savedGraph && savedGraph.revision === sourceRevision
        ? savedGraph.manifest.oxidal?.graph.nodes
        : undefined,
    changedNative: focus ? changedNativeBlocks(native) : undefined,
    canUndo: !!undoTarget || !!historyCommand(-1),
    canRedo: !!redoTarget || !!historyCommand(1),
    stepHistory,
    stepping,
    setStepping,
    rebuild,
    editChain,
    removeBlock,
    addScenes,
    deleteBlock,
    removedNote,
    undoRemoved,
    dismissRemoved: () => setRemovedNote(null),
    insertBlock,
    shift,
    shiftPath,
    clearSelection,
    canvasChoice,
    setCanvasChoice,
    switchPrepared,
    open,
    finish,
    saveCopy,
    resolveMixedCopy,
    dropBlock,
    addBefore,
    selectLaneTile,
    switchTile,
    setSelection,
  };
}

type MixedRigSession = ReturnType<typeof useMixedRigSession>;
type MixedRigView = NonNullable<MixedRigSession['view']>;
export type RigViewProps = { rig: MixedRigSession; vm: MixedRigView };

const SCENE_DRAFT_KEY = 'oxidal.mixed.scene-draft';
const isGains = (value: unknown): value is SceneGain[] =>
  Array.isArray(value) &&
  value.every(
    (g) =>
      typeof g === 'object' &&
      g !== null &&
      typeof (g as SceneGain).node === 'string' &&
      typeof (g as SceneGain).port === 'number' &&
      typeof (g as SceneGain).value === 'number',
  );
/** The scene draft this tab kept, if it is well formed. */
function readSceneDraft(): SceneDraft | null {
  try {
    const value: unknown = JSON.parse(
      sessionStorage.getItem(SCENE_DRAFT_KEY) ?? 'null',
    );
    if (typeof value !== 'object' || value === null) return null;
    const draft = value as SceneDraft;
    if (
      typeof draft.session !== 'string' ||
      typeof draft.gains !== 'object' ||
      draft.gains === null ||
      !Object.values(draft.gains).every(isGains) ||
      !(draft.added ?? []).every(
        (scene) =>
          typeof scene?.id === 'string' &&
          typeof scene.name === 'string' &&
          isGains(scene.gains),
      )
    )
      return null;
    return draft;
  } catch {
    return null;
  }
}

const HISTORY_KEY = 'oxidal.mixed.history';
/** The Undo and Redo history this tab kept, if it is well formed. */
function readHistory(): RigHistory | null {
  try {
    return parseHistory(
      JSON.parse(sessionStorage.getItem(HISTORY_KEY) ?? 'null'),
    );
  } catch {
    return null;
  }
}

const SCENE_EDIT_KEY = 'oxidal.mixed.scene-edit';
/** The scene this tab was editing, so its panel returns after a reload. */
function readSceneEdit(): { session: string; scene: string } | null {
  try {
    const value: unknown = JSON.parse(
      sessionStorage.getItem(SCENE_EDIT_KEY) ?? 'null',
    );
    const edit = value as { session?: unknown; scene?: unknown } | null;
    return edit &&
      typeof edit.session === 'string' &&
      typeof edit.scene === 'string'
      ? { session: edit.session, scene: edit.scene }
      : null;
  } catch {
    return null;
  }
}
