// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type AudioState,
  graphAudioCommand,
  graphAudioState,
  type KeepReady,
  keepReady,
  libraryCatalog,
  nativeState,
  playbackCommand,
  playbackState,
  type PresetDetails,
  presetDetails,
  presetLibrary,
  recallReadyRig,
  rigAudioCommand,
  type RigAudioState,
  rigAudioState,
  rigLibrary,
  setKeepReady,
  voiceCaptures,
} from './api';
import {
  configuredOrder,
  savedGroup,
  wholeBank,
} from './features/library/bankPlan';
import { needsModelFiles } from './features/library/importFile';

/**
 * One list of presets for every view. A preset is anything you load: a single
 * TONE3000 chain, or several in parallel switched by scenes. Which engine plays
 * it is an implementation detail; choosing one stops the other first.
 * @see docs/audio.md
 */
type PresetOrigin = 'tone3000' | 'oxidal_example' | 'mine';
export type PresetChoice = {
  details?: PresetDetails;
  origin: PresetOrigin;
  /** In the Library set list; items keep the catalog's set-list order. */
  inSetList?: boolean;
} & (
  | { kind: 'tone3000'; id: string; owned: boolean; name: string }
  | {
      kind: 'scenes';
      revision: string;
      name: string;
      scenes: string[];
      topology: 'serial' | 'parallel' | 'scenes';
      nativeInstances: number;
      lv2Instances: number;
    }
);

export const choiceKey = (
  c:
    | { kind: 'scenes'; revision: string }
    | { kind: 'tone3000'; id: string; owned: boolean },
) =>
  c.kind === 'scenes'
    ? `scenes:${c.revision}`
    : `${c.owned ? 'copy' : 'original'}:${c.id}`;

/** Key of the preset a TONE3000 session is playing, or '' for a draft. */
export const tone3000Key = (state: AudioState | null | undefined) =>
  state?.configured && !state.configured.draft
    ? choiceKey({
        kind: 'tone3000',
        id: state.configured.preset_id,
        owned: state.configured.owned,
      })
    : '';

/** Boost keys the daemon matches against what is playing (see boosts.rs). */
export const boostKey = {
  tone3000: (id: string, owned: boolean) =>
    `tone3000:${owned ? 'copy' : 'original'}:${id}`,
  scenes: (presetId: string) => `scenes:${presetId}`,
  scene: (presetId: string, sceneId: string) => `scenes:${presetId}#${sceneId}`,
};

export const rigTopologyLabel = (rig: {
  scenes: string[];
  topology: 'serial' | 'parallel' | 'scenes';
  native_instances: number;
  lv2_instances: number;
}) =>
  [
    // One TONE3000 preset may split and join inside, so it is not called serial.
    rig.topology === 'serial' &&
    !rig.lv2_instances &&
    rig.native_instances === 1
      ? ''
      : rig.topology === 'scenes'
        ? `${rig.scenes.length} ${rig.scenes.length === 1 ? 'scene' : 'scenes'}`
        : rig.topology === 'parallel'
          ? 'Parallel paths'
          : 'Serial chain',
    // Each instance is a whole TONE3000 chain, which holds its own blocks.
    rig.native_instances === 1
      ? 'NAM chain'
      : rig.native_instances
        ? `${rig.native_instances} NAM chains`
        : '',
    rig.lv2_instances
      ? `${rig.lv2_instances} ${rig.lv2_instances === 1 ? 'effect' : 'effects'}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

/**
 * One short line for a preset everywhere it is listed (7.27):
 * `{routing} · {contents}`, zero counts dropped. TONE3000 presets are a NAM chain.
 */
export function choiceSummary(choice: PresetChoice): string {
  if (choice.kind === 'tone3000') return 'NAM chain';
  const routing =
    choice.topology === 'scenes'
      ? `${choice.scenes.length} ${choice.scenes.length === 1 ? 'scene' : 'scenes'}`
      : choice.topology === 'parallel'
        ? 'Parallel paths'
        : 'Serial';
  const nam =
    choice.nativeInstances === 0
      ? ''
      : choice.nativeInstances === 1
        ? 'NAM'
        : `${choice.nativeInstances} NAM`;
  const fx = choice.lv2Instances ? `${choice.lv2Instances} fx` : '';
  const contents = [nam, fx].filter(Boolean).join(' + ');
  return contents ? `${routing} · ${contents}` : routing;
}

/** Where a preset came from, in the words the chooser tabs use. */
export const choiceSource = (choice: PresetChoice) =>
  choice.origin === 'mine'
    ? 'Mine'
    : choice.origin === 'oxidal_example'
      ? 'Oxidal sounds'
      : 'TONE3000';

/** Every saved rig: the device lists them 20 at a time. */
export async function allRigs() {
  const first = await rigLibrary();
  const presets = [...first.presets];
  let next = first.next;
  // A bound keeps a device that never ends a list from looping forever.
  for (let pages = 1; next && pages < 100; pages++) {
    const page = await rigLibrary(next);
    presets.push(...page.presets);
    next = page.next;
  }
  return { ...first, presets, next: null };
}

/** The last complete list, so a screen that opens again shows it at once. */
let lastChoices: PresetChoice[] = [];
export const knownPresetChoices = () => lastChoices;

/** One device set list; source failures remain visible and do not hide other formats. */
export async function loadPresetChoices(): Promise<{
  items: PresetChoice[];
  error: string;
}> {
  const [originals, native, rigs, catalog, details, captures] =
    await Promise.allSettled([
      presetLibrary(),
      nativeState(),
      allRigs(),
      libraryCatalog(),
      presetDetails(),
      voiceCaptures(),
    ]);
  const captureIds = new Set(
    (captures.status === 'fulfilled'
      ? (captures.value?.captures ?? [])
      : []
    ).flatMap(({ source }) =>
      source.source.kind === 'owned' ? [source.source.preset] : [],
    ),
  );
  const items: PresetChoice[] = [
    ...(rigs.status === 'fulfilled' ? rigs.value.presets : []).map(
      (p): PresetChoice => ({
        kind: 'scenes',
        revision: p.revision,
        name: p.name,
        scenes: p.scenes ?? [],
        topology: p.topology,
        nativeInstances: p.native_instances,
        lv2Instances: p.lv2_instances,
        origin: p.origin,
      }),
    ),
    ...(native.status === 'fulfilled' ? native.value.owned : [])
      .filter((p) => !captureIds.has(p.id))
      .map((p): PresetChoice => ({
        kind: 'tone3000',
        id: p.id,
        name: p.preset.name,
        owned: true,
        origin: 'mine',
      })),
    ...(originals.status === 'fulfilled' ? originals.value : [])
      .filter((p) => !needsModelFiles(p))
      .map((p): PresetChoice => ({
        kind: 'tone3000',
        id: p.sha256,
        name: p.name,
        owned: false,
        origin: 'tone3000',
      })),
  ];
  if (catalog.status === 'fulfilled') {
    const listed = new Map(
      catalog.value.items.map((item, index) => [
        `${item.kind}:${item.id}`,
        { item, index },
      ]),
    );
    const identity = (item: PresetChoice) =>
      `${item.kind === 'scenes' ? 'rig' : item.owned ? 'owned' : 'original'}:${item.kind === 'scenes' ? item.revision : item.id}`;
    // A save may finish between source requests. Unknown entries still join the
    // end; a confirmed archived entry must not reappear from an older response.
    for (let i = items.length - 1; i >= 0; i--) {
      const row = listed.get(identity(items[i]!));
      if (row?.item.archived || row?.item.superseded) items.splice(i, 1);
      else if (row)
        items[i] = {
          ...items[i]!,
          name: row.item.name,
          origin: row.item.origin ?? items[i]!.origin,
          inSetList: !!row.item.in_set_list,
        };
    }
    items.sort(
      (a, b) =>
        (listed.get(identity(a))?.index ?? Infinity) -
        (listed.get(identity(b))?.index ?? Infinity),
    );
  }
  if (details.status === 'fulfilled') {
    const saved = new Map(
      details.value.entries.map((e) => [
        `${e.entry.kind}:${e.entry.id}`,
        e.details,
      ]),
    );
    for (const item of items) {
      item.details = saved.get(
        `${item.kind === 'scenes' ? 'rig' : item.owned ? 'owned' : 'original'}:${item.kind === 'scenes' ? item.revision : item.id}`,
      );
    }
  }
  const failed = [
    originals.status === 'rejected' && 'originals',
    native.status === 'rejected' && 'saved copies',
    rigs.status === 'rejected' && 'presets with scenes',
    catalog.status === 'rejected' && 'set-list order',
  ].filter(Boolean);
  if (!failed.length) lastChoices = items;
  const metadataWarning =
    details.status === 'rejected' ? 'Preset details unavailable.' : '';
  const captureWarning =
    captures.status === 'rejected' ? 'Capture list unavailable.' : '';
  return {
    items,
    error: [
      metadataWarning,
      captureWarning,
      failed.length === 4
        ? 'Preset list unavailable'
        : failed.length
          ? `Some presets are unavailable (${failed.join(', ')})`
          : '',
    ]
      .filter(Boolean)
      .join(' '),
  };
}

const KEEP_READY = 'oxidal.prepared-rigs';
const GAPLESS_BANK_SIZE = 4;
const revisionPattern = /^[a-f0-9]{64}$/;
/** What an older Oxidal kept in this browser; only an import source now. */
function browserKeepReady(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEEP_READY) ?? '[]');
    return Array.isArray(saved)
      ? [
          ...new Set(
            saved.filter(
              (v): v is string =>
                typeof v === 'string' && revisionPattern.test(v),
            ),
          ),
        ]
      : [];
  } catch {
    return [];
  }
}
export type BankEntry = NonNullable<KeepReady['entries']>[number] & {
  pinned: boolean;
};
function normalizedBank(bank: KeepReady): BankEntry[] {
  return (
    bank.entries?.map((entry) => ({
      ...entry,
      pinned: entry.pinned ?? false,
    })) ??
    bank.revisions.map((revision) => ({
      id: revision,
      revision,
      pinned: false,
    }))
  );
}

/** Preserve legacy selections until the device acknowledges the import. */
export async function readBank(): Promise<BankEntry[]> {
  const device = await keepReady();
  const local = browserKeepReady();
  if (!local.length) return normalizedBank(device);
  const result = device.revisions.length ? device : await setKeepReady(local);
  try {
    localStorage.removeItem(KEEP_READY);
  } catch {
    /* storage is optional */
  }
  return normalizedBank(result);
}
export async function readKeepReady(): Promise<string[]> {
  return (await readBank()).map((e) => e.revision);
}
export async function writeKeepReady(revisions: string[]): Promise<string[]> {
  const unique = [...new Set(revisions)];
  if (unique.some((id) => !revisionPattern.test(id)))
    throw new Error('Invalid bank revision.');
  const bank = await setKeepReady(unique);
  window.dispatchEvent(new Event('oxidal-bank-change'));
  return bank.revisions;
}
export async function writeBank(entries: BankEntry[]): Promise<BankEntry[]> {
  const bank = await setKeepReady(
    entries.map((e) => e.revision),
    entries,
  );
  window.dispatchEvent(new Event('oxidal-bank-change'));
  return normalizedBank(bank);
}

/** Only live worker confirmation permits bank recall. Never open a cold rig. */
export async function recallBankEntry(
  entry: BankEntry,
  expectedPlaying?: string,
): Promise<void> {
  const rig = await rigAudioState();
  const playing = rig.configured?.revision;
  if (expectedPlaying && expectedPlaying !== playing)
    throw new Error('The playing rig changed. Try again.');
  if (!playing || !readyRevisions(rig).includes(entry.revision))
    throw new Error('This rig is not ready. Prepare it in Gapless Bank.');
  if (playing === entry.revision) return;
  await recallReadyRig({ id: entry.id, revision: entry.revision, playing });
}

/** The bounded adjacent bank containing a selected Library rig. */
export function gaplessBank(revision: string, ordered: string[]): string[] {
  const unique = [...new Set(ordered)].filter((id) =>
    /^[a-f0-9]{64}$/.test(id),
  );
  const index = unique.indexOf(revision);
  if (index < 0) return [revision];
  const start = Math.floor(index / GAPLESS_BANK_SIZE) * GAPLESS_BANK_SIZE;
  return unique.slice(start, start + GAPLESS_BANK_SIZE);
}

const RELEASE_MS = 10000;
async function released<T extends { device_owned: boolean }>(
  state: T,
  read: () => Promise<T>,
) {
  // Stop normally answers with the released device and the revision for the
  // next command. Poll only when shutdown is still in progress.
  const until = performance.now() + RELEASE_MS;
  while (state.device_owned) {
    if (performance.now() > until)
      throw new Error('The other preset did not stop in time. Try again.');
    await new Promise((r) => setTimeout(r, 150));
    state = await read();
  }
  return state;
}

async function stopRig(rig: RigAudioState) {
  const next = await rigAudioCommand(rig, { kind: 'stop' });
  return released(next, rigAudioState);
}

async function freeForScenes(rig: RigAudioState) {
  // All three engines share one device permit. When the mixed worker owns
  // it, checking the other two cannot add a usable stream or free a device.
  if (rig.device_owned && rig.configured) {
    return { rig: await stopRig(rig), stream: rig.configured.stream };
  }
  return freeInterface(null, rig);
}

/**
 * Stop each engine holding the interface except the native engine when it
 * can switch in place. Keep the revisions we checked for guarded commands.
 */
async function freeInterface(keep: 'tone3000' | null, opening?: RigAudioState) {
  const [native, rig, graph] = await Promise.all([
    playbackState(),
    opening ?? rigAudioState(),
    graphAudioState(),
  ]);
  const nextNative =
    keep !== 'tone3000' && native.device_owned
      ? await released(
          await playbackCommand(native, { kind: 'stop' }),
          playbackState,
        )
      : native;
  const stoppedRig = rig.device_owned ? await stopRig(rig) : undefined;
  const stoppedGraph = graph.device_owned
    ? await released(
        await graphAudioCommand(graph, { kind: 'stop' }),
        graphAudioState,
      )
    : undefined;
  return {
    native: nextNative,
    rig: stoppedRig ?? rig,
    stoppedRig,
    stoppedGraph,
    stream:
      rig.configured?.stream ??
      native.configured?.stream ??
      graph.configured?.stream ??
      null,
  };
}

/**
 * Plays a TONE3000 preset, stopping a preset with scenes if one is playing.
 * If the preset cannot start, the sound that was playing starts again, with
 * its unsaved edits, so a bad file never leaves the unit silent.
 */
export async function playTone3000(id: string, owned: boolean) {
  const { native, stoppedRig, stoppedGraph } = await freeInterface('tone3000');
  try {
    return await playbackCommand(native, {
      kind: 'load_preset',
      preset_id: id,
      owned,
    });
  } catch (error) {
    const resumed = stoppedRig
      ? rigAudioCommand(stoppedRig, { kind: 'restart' })
      : stoppedGraph
        ? graphAudioCommand(stoppedGraph, { kind: 'restart' })
        : null;
    if (!resumed) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    try {
      await resumed;
    } catch (resumeError) {
      throw new Error(
        `${reason} The previous sound could not start again; use Restart audio.`,
        { cause: resumeError },
      );
    }
    throw new Error(`${reason} The previous sound is playing again.`, {
      cause: error,
    });
  }
}

/** Starts from the source file when explicitly discarding an Oxidal working preset. */
export async function playSavedTone3000(id: string, owned: boolean) {
  const { stream, native } = await freeInterface(null);
  if (!stream) throw new Error('Choose an audio interface in Settings first.');
  return playbackCommand(native, {
    kind: 'start',
    settings: { preset_id: id, stream, owned, draft: false, working: null },
  });
}

/**
 * Plays a preset with scenes: a gapless switch when it is kept ready, a resume
 * with its unsaved edits when it was the last one playing, else a fresh start.
 */
export async function playScenes(
  revision: string,
  adjacent: string[] = [],
  onColdStart?: () => void,
) {
  await playScenesWithReadback(revision, adjacent, onColdStart);
}

async function playScenesWithReadback(
  revision: string,
  adjacent: string[],
  onColdStart?: () => void,
) {
  const rig = await rigAudioState();
  if (rig.phase === 'running' && rig.control && rig.configured) {
    if (rig.configured.revision === revision) return rig;
    const ready = rig.control.prepared?.find(
      (p) => p.revision === revision && !p.error,
    );
    if (ready) {
      return rigAudioCommand(rig, {
        kind: 'switch',
        command: {
          session: rig.control.session,
          expected_revision: rig.control.revision,
          revision,
          fade_frames: Math.max(
            2,
            Math.round(rig.configured.stream.input.sample_rate / 100),
          ),
        },
      });
    }
  }
  if (rig.configured?.revision === revision && rig.phase !== 'running') {
    // Resuming keeps the unsaved edits the daemon holds for this preset.
    const { rig: next } = await freeForScenes(rig);
    return rigAudioCommand(next, { kind: 'restart' });
  }
  // The prepared bank can change after the picker renders. Review the cold
  // start before releasing the interface that still owns the live edits.
  if (onColdStart) {
    onColdStart();
    return;
  }
  // A failed membership read must not turn a live bank into an adjacent group.
  const keep = await readBank();
  // Starting a worker prepares every requested rig before the first sound.
  // Leave the saved bank intact while trying an unprepared Library sound.
  const outside = keep.length > 0 && !keep.some((e) => e.revision === revision);
  if (outside && rig.control?.prepared?.some((p) => p.modified))
    throw new Error('Save edits to the other prepared presets first.');
  const whole = wholeBank(keep, revision);
  const saved = savedGroup(keep, revision, rig.configured);
  const bank = outside
    ? []
    : keep.length
      ? (saved ?? whole.planned)
      : gaplessBank(revision, adjacent.length ? adjacent : [revision]);
  const previous = configuredOrder(rig.configured);
  const alternatives = bank.filter((id) => id !== revision);
  const position = previous.includes(revision)
    ? previous
        .slice(0, previous.indexOf(revision))
        .filter((id) => alternatives.includes(id)).length
    : keep.length && !outside && !saved
      ? whole.position
      : alternatives.length;
  const { stream, rig: next } = await freeForScenes(rig);
  if (!stream)
    throw new Error(
      'Choose the input, output and buffer in Settings → Audio first.',
    );
  return rigAudioCommand(next, {
    kind: 'start',
    settings: {
      revision,
      stream,
      recall: null,
      ...(keep.length && position ? { active_position: position } : {}),
      prepared: alternatives.map((id) => ({
        revision: id,
        recall:
          rig.configured?.revision === id
            ? (rig.configured.recall ?? null)
            : (rig.configured?.prepared?.find((p) => p.revision === id)
                ?.recall ?? null),
      })),
    },
  });
}

export function outsideRevision(entries: BankEntry[], audio: RigAudioState) {
  const ids = new Set(entries.map((e) => e.revision));
  const order = configuredOrder(audio.configured);
  if (
    order.length !== ids.size + 1 ||
    !ids.has(audio.configured?.revision ?? '') ||
    !entries.every((e) => order.includes(e.revision))
  )
    return undefined;
  return order.find((id) => !ids.has(id));
}

export type BankPreview = {
  audio: RigAudioState;
  entries: BankEntry[];
  planned: string[];
  position?: number;
  library?: string;
};

/** Recheck the selection before measuring and again just before restarting. */
export async function reviewPreparation(
  preview?: BankPreview,
): Promise<BankPreview> {
  const rig = await rigAudioState();
  const revision = rig.configured?.revision;
  if (rig.phase !== 'running' || !revision)
    throw new Error('Play a preset first.');
  const bank = await readBank();
  if (
    preview &&
    (preview.audio.session !== rig.session ||
      preview.audio.revision !== rig.revision ||
      preview.audio.configured?.revision !== revision ||
      JSON.stringify(preview.entries) !== JSON.stringify(bank))
  )
    throw new Error(
      'The bank or rig changed. Review the new selection before restarting.',
    );
  const library = preview ? preview.library : outsideRevision(bank, rig);
  const whole = wholeBank(bank, revision, { extra: !!library });
  return {
    audio: rig,
    entries: bank,
    planned: preview?.planned ?? whole.planned,
    position: preview ? preview.position : whole.position,
    library,
  };
}

/**
 * Ask the audio owner to replace the prepared group and retain the playing rig.
 * Only the worker's readback reports Ready.
 * @see docs/library.md#gapless-preset-switching
 */
export async function prepareKeepReady(
  preview: BankPreview,
  signal: AbortSignal,
) {
  const {
    audio: rig,
    planned: keep,
    position,
    library,
  } = await reviewPreparation(preview);
  signal.throwIfAborted();
  await rigAudioCommand(rig, {
    kind: 'prepare_bank',
    ...(position && position <= keep.length
      ? { active_position: position }
      : {}),
    ...(library ? { library } : {}),
    revisions: keep.filter((id) => id !== rig.configured?.revision),
  });
}

/** Revisions the worker confirms are loaded now: the playing one and its bank. */
export function readyRevisions(rig: {
  phase: string;
  configured?: { revision: string } | null;
  control?: { prepared?: { revision: string; error?: string | null }[] } | null;
}) {
  if (rig.phase !== 'running' || !rig.configured) return [];
  return [
    rig.configured.revision,
    ...(rig.control?.prepared ?? [])
      .filter((p) => !p.error)
      .map((p) => p.revision),
  ];
}

/** Whether opening `choice` discards unsaved edits to the playing scenes preset. */
export function discardsSceneEdits(
  choice: PresetChoice,
  playing: { revision?: string; modified?: boolean; ready?: string[] },
) {
  return (
    choice.kind === 'scenes' &&
    !!playing.modified &&
    choice.revision !== playing.revision &&
    !(playing.ready ?? []).includes(choice.revision)
  );
}

export function playChoice(choice: PresetChoice, onColdStart?: () => void) {
  return choice.kind === 'scenes'
    ? playScenesWithReadback(choice.revision, [], onColdStart)
    : playTone3000(choice.id, choice.owned).then(() => undefined);
}
