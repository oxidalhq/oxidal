// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { createElement } from 'react';

import { glyphFor } from '@oxidal/design-system/lib/block-glyphs';

import type {
  PresetBlock,
  RigAudioState,
  RigControl,
  RigDocument,
} from '../../api';
import type { SceneLanes } from '../../components/RouteTree';
import { GearIcon } from '../../GearIcon';
import type {
  SceneNativeBypass,
  SceneNativeControl,
} from '../../generated/contract';
import { layoutBlocks } from '../../layoutBlocks';
import { gearLabel, gearType } from '../../lib/gearLabel';
import { lv2Control } from '../../lv2Control';
import { oxidalEffectControls } from '../../oxidalEffectLabels';
import {
  blockKind,
  chainLanes,
  chainRoute,
  type IdStep,
  isRigBlockNode,
  type RigBlockVM,
  type RigLaneVM,
  routeBranchOf,
  routeSpot,
  withLiveGains,
} from '../../rigChain';
import { controlGroup } from '../../rigControls';
import { rigNodeLabel } from '../../rigDraft';
import { sceneMixRoute, sceneSplitIndex } from '../../rigRoute';
import type { SceneBypass } from '../../sceneBypass';
import {
  branchEffects,
  type NewScene,
  type SceneControl,
  scenePaths,
} from '../../sceneEdit';
import { readScenes } from '../../sceneFormat';
import { graphRoute } from './graphRoute';
import {
  BLOCK_ENABLED_SUFFIX,
  BLOCK_ENABLED_SUFFIX_OPTIONAL_LANE,
} from './nativeLanes';

/**
 * Pure view model of the sounding mixed rig: the selected block, its controls,
 * scene and effect lanes, splits and the Perform lanes, derived from confirmed
 * state and the opened document. Commands live in useMixedRigSession.
 * @see docs/mixed-engine.md
 * @see docs/interface.md
 */

export const key = (c: RigControl) => JSON.stringify(c.target);
/** Actual mixed readback only; an edited document never masquerades as sounding. */
/** A tile id unique across scene lanes: the branch node, then its block. */
export const laneBlockId = (node: string, block: string) => `${node}::${block}`;
/** The node part of an end-of-lane + tile. */
const END = 'end';

export type SceneGain = { node: string; port: number; value: number };

/** Every block id of a routing tree, in order. */
const stepIds = (steps: IdStep[]): string[] =>
  steps.flatMap((step) =>
    typeof step === 'string' ? [step] : step.branches.flatMap(stepIds),
  );

type RigActivity = {
  edit?: unknown;
  editing?: boolean;
  picker?: unknown;
  switching?: boolean;
};
/**
 * Looking is always allowed, so selection only waits for what would move
 * under it: an open setting dialog, an open chooser, or a save in flight.
 */
export const rigLocked = (rig: RigActivity): boolean =>
  !!rig.edit || !!rig.picker || !!rig.editing;
/**
 * The one rule for when the rig's actions wait: the rig is not ready or a
 * command is in flight (`disabled` of the view model), selection is locked,
 * or another preset is being switched in. Every action under `features/rig`
 * uses this; a dialog's own buttons and the engine controls, which must work
 * while the rig is stopped, keep their own state.
 */
export const rigBusy = (vm: { disabled: boolean }, rig: RigActivity): boolean =>
  vm.disabled || rigLocked(rig) || !!rig.switching;

/**
 * Chain edits (add, remove, move, split) change the preset, not the sound, so
 * they wait only for a connected rig with no command in flight. A stopped or
 * failed rig can still be edited: the daemon keeps the result as its draft.
 */
export const rigEditBusy = (
  vm: { structureDisabled: boolean },
  rig: RigActivity,
): boolean => vm.structureDisabled || rigLocked(rig) || !!rig.switching;

type SceneBranchDef = { id: string; name?: string; gains: SceneGain[] };
/** The scene paths a preset with scene lanes declares, in lane order. */
function sceneBranchDefs(document: RigDocument | null): SceneBranchDef[] {
  const extension = document
    ? readScenes<{ branches?: SceneBranchDef[] }>(document.manifest)
    : undefined;
  return Array.isArray(extension?.branches)
    ? extension.branches.filter(
        (branch) =>
          typeof branch.id === 'string' && Array.isArray(branch.gains),
      )
    : [];
}

/**
 * The lane a scene sounds: the first path its levels open, read from the
 * scene's gains. Falls back to the path with the scene's id, then to none (-1).
 */
export function soundingLane(
  scene: { id: string; gains: SceneGain[] } | undefined,
  branches: SceneBranchDef[],
): number {
  if (!scene) return -1;
  const [open] = scenePaths(scene, branches);
  return open ?? branches.findIndex((branch) => branch.id === scene.id);
}
export type SceneDraft = {
  session: string;
  gains: Record<string, SceneGain[]>;
  added?: NewScene[];
  /** Effect settings changed with Update scene, by scene id. */
  controls?: Record<string, SceneControl[]>;
  bypass?: Record<string, SceneBypass[]>;
  native_controls?: Record<string, SceneNativeControl[]>;
  native_bypass?: Record<string, SceneNativeBypass[]>;
};

/**
 * Whether the rig still plays the preset that a Save box was opened for. A
 * first edit moves the sound to a working copy a moment later, and the device
 * counts every change of status; neither makes it another preset.
 */
export function samePreset(
  opened: RigAudioState,
  now: RigAudioState,
  copyOnEdit?: { copy: string; source: string } | null,
) {
  const before = opened.configured?.revision;
  const playing = now.configured?.revision;
  return (
    !!playing &&
    (playing === before ||
      (copyOnEdit?.copy === playing && copyOnEdit.source === before))
  );
}

export type MixedRigViewInput = {
  state: RigAudioState;
  connected: boolean;
  matching: RigDocument | null;
  revision: string | undefined;
  selection: { revision: string; node: string } | null;
  nativeSelection: { node: string; target: string } | null;
  busy: boolean;
  eqBusy: boolean;
  readError: string;
  edit: { control: RigControl; value: number } | null;
  saveOpening: RigAudioState | null;
  /** The unlisted copy that holds the edits of a preset not in Mine. */
  copyOnEdit?: { copy: string; source: string } | null;
  sceneDraft: { session: string; scene: string } | null;
  sceneUpdates: SceneDraft | null;
  gears: Record<string, Record<string, string>>;
  narrow: boolean;
  switching: boolean;
  /** An edit's new version is starting: the chain stays drawn meanwhile. */
  applying?: boolean;
  /** Protect is on: the rig plays and scenes switch, but nothing is edited. */
  protect?: boolean;
  /** The model blocks of each saved preset in the rig, by SHA-256, read from
   * the files: they draw a chain the engine has not reported yet. */
  fileBlocks?: ReadonlyMap<string, PresetBlock[]>;
};

export function mixedRigViewModel({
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
  switching,
  applying = false,
  protect = false,
  fileBlocks,
}: MixedRigViewInput) {
  const running = state.phase === 'running';
  const nodes =
    matching?.manifest.oxidal?.graph.nodes.filter(isRigBlockNode) ?? [];
  // An empty node is a cleared selection (the sheet's Close); with no choice
  // for this revision the first block is selected.
  const chosen =
    selection && selection.revision === revision ? selection.node : null;
  const selected =
    chosen === ''
      ? undefined
      : (nodes.find((n) => n.id === chosen) ??
        nodes.find((n) => n.kind !== 'output'));
  const stageRole = matching?.manifest.tone3000.instances.find(
    (n) => n.id === selected?.instance,
  )?.processingRole;
  const stageLabels: Record<string, string> = {
    enabled: stageRole === 'cab' ? 'IR enabled' : 'Capture enabled',
    normalize: 'Normalize',
    inputGain: 'Input gain',
    outputGain: 'Output gain',
    mix: 'Mix',
  };
  const selectedPluginUri = matching?.manifest.oxidal?.lv2.find(
    (p) => p.id === selected?.instance,
  )?.pluginUri;
  const controls = oxidalEffectControls(
    state.control?.controls.filter(
      (c) => 'node' in c.target && c.target.node === selected?.id,
    ) ?? [],
    selectedPluginUri,
  ).map((c) => {
    // A guarded stage has exactly one source block; its selected tile supplies
    // context. Keep qualified globals and whole/multi-block labels unchanged.
    if (
      (stageRole === 'amp' || stageRole === 'cab') &&
      c.target.kind === 'native' &&
      c.target.parameter.startsWith('block:')
    ) {
      const label = stageLabels[c.target.parameter.split(':').at(-1)!];
      if (label) return { ...c, label };
    }
    return c;
  });
  const currentSave =
    !state.save?.copy_id &&
    !state.save?.working &&
    state.save?.source_session === state.control?.session
      ? state.save
      : null;
  const changed =
    !!state.control &&
    state.control.modified &&
    !(
      currentSave?.saved_revision &&
      currentSave.source_control_revision === state.control.revision
    );
  const nativeLoad = (() => {
    const engines = state.control?.authoring ?? [];
    const blocks = engines.reduce(
      (count, row) => count + layoutBlocks(row.status.layout).length,
      0,
    );
    const sizes = engines.flatMap((row) =>
      (row.status.settings ?? []).filter((setting) =>
        setting.target.endsWith(':slimSize'),
      ),
    );
    const full = sizes.filter((setting) => setting.value === 1).length;
    const lite = sizes.filter((setting) => setting.value === 0).length;
    const scaled = sizes.length - full - lite;
    const oversampling = [
      ...new Set(
        engines.map((row) => {
          const enabled = row.status.settings?.find(
            (setting) => setting.target === 'osEnabled',
          );
          const factor = row.status.settings?.find(
            (setting) => setting.target === 'osFactor',
          );
          return enabled?.value === 1 ? factor?.display : 'Off';
        }),
      ),
    ].filter(Boolean);
    return {
      engines: engines.length,
      blocks,
      full,
      lite,
      scaled,
      oversampling,
    };
  })();
  const modelChange = state.control?.model_change;
  const modelPending =
    !!modelChange &&
    ['verifying', 'preparing', 'ready', 'applying'].includes(
      modelChange.progress.phase,
    );
  const unavailable =
    !connected || busy || eqBusy || !running || !!readError || modelPending;
  const measuring = state.control?.authoring?.some(
    (row) =>
      row.status.tools?.balance.state === 'listening' ||
      row.status.tools?.alignment.state === 'listening',
  );
  const disabled = unavailable || !!measuring || !matching;
  /** Not playing but still holding a preset: edits become the draft that
   * Resume or Retry plays. */
  const draft =
    !running &&
    (state.phase === 'stopped' || state.phase === 'failed') &&
    !!state.configured &&
    !!matching;
  const structureDisabled = running
    ? disabled
    : !draft || !connected || busy || !!readError;
  // What holds the block's controls: everything above except a command in
  // flight, which only delays the next value (no flicker while dragging).
  const controlsHeld =
    protect ||
    !connected ||
    eqBusy ||
    !running ||
    !!readError ||
    modelPending ||
    !!measuring ||
    !matching;
  const nativeModels = state.control?.slots?.find(
    (s) => s.node === selected?.id,
  );
  const slots = nativeModels?.slots ?? [];
  const wholeNative =
    !!nativeModels && stageRole !== 'amp' && stageRole !== 'cab';
  const eqBlocks =
    state.control?.eq?.find((e) => e.node === selected?.id)?.blocks ?? [];
  const nativeTarget =
    nativeSelection && nativeSelection.node === selected?.id
      ? nativeSelection.target
      : 'global';
  /** The TONE3000 tone behind the selected block of a TONE3000 node, when known. */
  const selectedCapture = (() => {
    if (selected?.kind !== 'tone3000') return null;
    const layout = state.control?.authoring?.find((a) => a.node === selected.id)
      ?.status.layout;
    const blocks = layoutBlocks(layout);
    // With no block chosen, a node of one block is that block.
    const block =
      blocks.find((b) => b.id === nativeTarget) ??
      (nativeTarget === 'global' && blocks.length === 1
        ? blocks[0]
        : undefined);
    return block;
  })();
  const selectedToneId = selectedCapture?.tone_id ?? null;
  const eqBlock = wholeNative
    ? eqBlocks.find((e) => e.block_id === nativeTarget)
    : eqBlocks[0];
  const selectedModel = state.control?.models
    ?.find((row) => row.node === selected?.id)
    ?.assignments.find((assignment) => assignment.target === eqBlock?.block_id);
  const visibleControls = controls
    .filter((c) => {
      if (c.target.kind === 'bypass') return false;
      if (!wholeNative || c.target.kind !== 'native') return true;
      const p = c.target.parameter;
      if (eqBlock) return p.startsWith(`block:${eqBlock.block_id}:`);
      return (
        !p.startsWith('block:') &&
        controlGroup(p) === (nativeTarget === 'global' ? 'tone' : nativeTarget)
      );
    })
    .map((c) => {
      if (!eqBlock || !wholeNative || c.target.kind !== 'native') return c;
      const suffix = c.target.parameter.split(':').at(-1)!;
      const labels: Record<string, string> = {
        enabled: 'Enabled',
        normalize: 'Normalize',
        inputGain: 'Input gain',
        outputGain: 'Output gain',
        mix: 'Mix',
      };
      return { ...c, label: labels[suffix] ?? c.label };
    });
  const saveStale =
    !!saveOpening && !busy && !samePreset(saveOpening, state, copyOnEdit);
  const scale = edit
    ? lv2Control({
        minimum: edit.control.minimum,
        maximum: edit.control.maximum,
        integer: edit.control.integer,
        toggled: edit.control.toggle,
        logarithmic: edit.control.logarithmic,
        scale_points: edit.control.scale_points,
      })
    : undefined;
  /** Each capture's type: from its artwork, else from the rig's own copy. */
  const gearsOf = (instance: string): Record<string, string> => {
    const preset = matching?.manifest.tone3000.instances.find(
      (i) => i.id === instance,
    )?.preset;
    const sha = matching?.manifest.resources.find(
      (r) => r.id === preset,
    )?.sha256;
    const file = (sha && fileBlocks?.get(sha)) || [];
    return {
      ...Object.fromEntries(file.map((b) => [b.id, b.gear])),
      ...Object.fromEntries(
        Object.entries(gears[instance] ?? {}).filter(([, gear]) => gear),
      ),
    };
  };
  /** The switch of a whole block, when it has the block bypassed. */
  const bypassed = (node: string) =>
    state.control?.controls.find(
      (c) =>
        c.target.kind === 'bypass' && c.target.node === node && c.value === 1,
    );
  const describeNode = (n: (typeof nodes)[number]) => {
    const branch = state.control?.branches?.find((b) => b.id === n.id);
    const bypass = state.control?.controls.find(
      (c) => c.target.kind === 'bypass' && c.target.node === n.id,
    );
    const plugin = matching?.manifest.oxidal?.lv2.find(
      (p) => p.id === n.instance,
    );
    const role = matching?.manifest.tone3000.instances.find(
      (i) => i.id === n.instance,
    )?.processingRole;
    const captures =
      state.control?.controls.filter(
        (c) =>
          c.target.kind === 'native' &&
          c.target.node === n.id &&
          c.target.parameter.startsWith('block:') &&
          c.target.parameter.endsWith(':enabled'),
      ) ?? [];
    const activeModel = captures[0];
    // An amp or cabinet can also be switched off by itself, in its own panel.
    const captureOff =
      captures.length > 0 && captures.every((c) => c.value === 0);
    const modelName = activeModel?.label.replace(BLOCK_ENABLED_SUFFIX, '');
    const label =
      (modelName && (role === 'amp' || role === 'cab')
        ? `${role === 'amp' ? 'Amp' : 'Cab'} · ${modelName}`
        : undefined) ??
      rigNodeLabel(matching, n.id) ??
      (n.kind === 'tone3000'
        ? 'TONE3000'
        : n.kind === 'lv2'
          ? (plugin?.pluginUri.split(/[/#]/).pop() ?? 'Effect')
          : 'Mix');
    const knownGears = [...new Set(Object.values(gearsOf(n.instance ?? '')))];
    const gear =
      role === 'amp' || role === 'cab'
        ? role
        : knownGears.length === 1
          ? knownGears[0]!
          : knownGears.includes('amp') && knownGears.includes('cab')
            ? 'full-rig'
            : '';
    // LV2 effects and mix points are named by plugin URI/label, not a gear type.
    const hint = `${label} ${plugin?.pluginUri ?? ''} ${n.kind === 'merge' ? 'mix' : ''}`;
    return {
      branch,
      bypass,
      /** What switches this block in and out: whichever switch has it off. */
      power:
        captureOff && captures.length === 1 && bypass?.value !== 1
          ? activeModel
          : bypass,
      label,
      block: {
        id: n.id,
        label,
        kind: blockKind(gear, hint),
        caption:
          n.kind === 'tone3000'
            ? `TONE3000 · ${gear ? gearLabel(gear) : 'Preset'}`
            : undefined,
        type: n.kind === 'tone3000' ? gearType(gear) : undefined,
        drawing: n.kind === 'merge' ? undefined : glyphFor(gear, hint),
        // A bypass control value of 1 means bypassed; branches report enabled.
        on: !captureOff && (branch ? branch.enabled : bypass?.value !== 1),
        face: createElement(GearIcon, { gear, name: hint }),
      },
    };
  };
  const selectedView = selected && describeNode(selected);
  /** Title for the controls sheet of the selected block (7.28). */
  const selectedSheet = selectedView
    ? {
        label: selectedView.label,
        detail:
          selectedView.branch && selectedView.branch.name !== selectedView.label
            ? `Path · ${selectedView.branch.name}`
            : selectedView.branch
              ? 'Path'
              : undefined,
      }
    : null;
  // Scenes rigs: each branch is a whole native preset. Draw it as a chain lane
  // of its own blocks, in scene order, with the sounding scene's lane bright.
  const sceneList = state.control?.scenes?.scenes ?? [];
  const soundingScene = sceneList.find((s) => s.id === state.control?.scene);
  const draftScene =
    sceneDraft && sceneDraft.session === state.control?.session
      ? sceneDraft.scene
      : null;
  const editingScene =
    soundingScene ??
    (draftScene
      ? sceneList.find((scene) => scene.id === draftScene)
      : undefined);
  const editingSceneGains =
    editingScene?.gains.map((gain) => {
      const control = state.control?.controls.find(
        (candidate) =>
          candidate.target.kind === 'merge' &&
          candidate.target.node === gain.node &&
          candidate.target.port === gain.port,
      );
      return { ...gain, value: control?.value ?? gain.value };
    }) ?? [];
  const drafts =
    sceneUpdates && sceneUpdates.session === state.control?.session
      ? sceneUpdates.gains
      : {};
  const addedScenes =
    sceneUpdates && sceneUpdates.session === state.control?.session
      ? (sceneUpdates.added ?? [])
      : [];
  const draftCount = new Set([
    ...Object.keys(drafts),
    ...(sceneUpdates?.session === state.control?.session
      ? [
          ...Object.keys(sceneUpdates?.controls ?? {}),
          ...Object.keys(sceneUpdates?.bypass ?? {}),
          ...Object.keys(sceneUpdates?.native_controls ?? {}),
          ...Object.keys(sceneUpdates?.native_bypass ?? {}),
        ]
      : []),
    ...addedScenes.map((scene) => scene.id),
  ]).size;
  const editingBase = editingScene
    ? (drafts[editingScene.id] ?? editingScene.gains)
    : [];
  const sceneMixChanged =
    !!editingScene &&
    editingBase.some(
      (gain, index) =>
        Math.abs(gain.value - (editingSceneGains[index]?.value ?? gain.value)) >
        0.0001,
    );
  const sceneMix = (() => {
    if (!editingScene) return [];
    const value = (node: string, port: number) =>
      editingSceneGains.find((gain) => gain.node === node && gain.port === port)
        ?.value;
    const branches = state.control?.scenes?.branches ?? [];
    if (branches.length)
      return branches.flatMap((branch) => {
        const values = branch.gains.flatMap((gain) => {
          const current = value(gain.node, gain.port);
          return current == null ? [] : [current];
        });
        return values.length
          ? [{ name: branch.name, value: Math.max(...values) }]
          : [];
      });
    const byName = new Map<string, number>();
    for (const gain of editingSceneGains) {
      const label = rigNodeLabel(matching, gain.node);
      if (!label?.endsWith(' send')) continue;
      const name = label.slice(0, -' send'.length);
      byName.set(name, Math.max(byName.get(name) ?? 0, gain.value));
    }
    return [...byName].map(([name, value]) => ({ name, value }));
  })();
  const sceneExtension = matching
    ? readScenes<{ branches?: { id?: unknown }[] }>(matching.manifest)
    : undefined;
  // Named gain snapshots also use the scenes extension, but they are not one
  // TONE3000 branch per scene. Only the composer's explicit branch catalogue
  // may be presented as scene lanes.
  const sceneBranchIds = Array.isArray(sceneExtension?.branches)
    ? sceneExtension.branches.flatMap((branch) =>
        typeof branch.id === 'string' ? [branch.id] : [],
      )
    : [];
  const sceneBranches = sceneBranchIds.flatMap((id) => {
    const node = nodes.find((candidate) => candidate.id === id);
    return node?.kind === 'tone3000' ? [node] : [];
  });
  /** A TONE3000 node's own blocks as tiles, empty slots as + tiles. */
  const nativeTiles = (n: (typeof nodes)[number]): RigBlockVM[] => {
    const layout = state.control?.authoring?.find((a) => a.node === n.id)
      ?.status.layout;
    // A stereo or routed chain keeps each block's lane, so it draws as its
    // lanes: blocks before the split, Left and Right, blocks after the merge.
    const laneOf = new Map<object, NonNullable<RigBlockVM['stereoLane']>>();
    const head = layout?.head ?? [];
    const tail = layout?.tail ?? [];
    const right = layout?.stereo ? (layout.right ?? []) : [];
    const blocks = [...head, ...(layout?.left ?? []), ...right, ...tail];
    if (layout && (layout.stereo || head.length || tail.length)) {
      for (const b of head) laneOf.set(b, 'head');
      for (const b of layout.left ?? []) laneOf.set(b, 'left');
      for (const b of right) laneOf.set(b, 'right');
      for (const b of tail) laneOf.set(b, 'tail');
    }
    const known = gearsOf(n.instance ?? '');
    // Until the engine reports this node, draw its blocks from the saved file,
    // under the ids the engine will use, so the live state replaces them in
    // place. They are tagged Loading while audio is coming up.
    if (!layout && fileBlocks?.size) {
      const tone = matching?.manifest.tone3000.instances.find(
        (i) => i.id === n.instance,
      );
      // Both split stages reference the whole file. Neither owns its full
      // layout, so keep the stage tile and its live model label.
      if (tone?.processingRole === 'amp' || tone?.processingRole === 'cab')
        return [];
      const resource = matching?.manifest.resources.find(
        (r) => r.id === tone?.preset,
      );
      const saved = resource && fileBlocks?.get(resource.sha256);
      if (saved?.length) {
        const routed = saved.some((b) => b.lane !== 'left');
        const coming = state.phase === 'starting' || state.phase === 'running';
        return saved.map((b) => ({
          stereoLane: routed
            ? (b.lane as NonNullable<RigBlockVM['stereoLane']>)
            : undefined,
          id: laneBlockId(n.id, b.id),
          label: b.title || 'Block',
          kind: blockKind(b.gear, b.title),
          caption: `TONE3000 · ${b.gear ? gearLabel(b.gear) : 'Model'}`,
          type: gearType(b.gear),
          drawing: glyphFor(b.gear, b.title),
          on: true,
          face: createElement(GearIcon, { gear: b.gear, name: b.title }),
          load: coming ? ('loading' as const) : undefined,
        }));
      }
    }
    return blocks
      .filter(
        (block) =>
          !block.insert ||
          state.control?.slots
            ?.find((row) => row.node === n.id)
            ?.slots.some((slot) => slot.target === block.id),
      )
      .map((block) => {
        if (block.insert)
          return {
            stereoLane: laneOf.get(block),
            id: laneBlockId(n.id, block.id),
            label: 'Empty slot',
            kind: blockKind('', ''),
            on: false,
            face: null,
            empty: true,
          };
        const load =
          !block.load || block.load === 'ready' ? undefined : block.load;
        const enabled = state.control?.controls.find(
          (c) =>
            c.target.kind === 'native' &&
            c.target.node === n.id &&
            c.target.parameter === `block:${block.id}:enabled`,
        );
        const name =
          enabled?.label.replace(BLOCK_ENABLED_SUFFIX_OPTIONAL_LANE, '') ??
          'Block';
        const assigned = state.control?.models
          ?.find((row) => row.node === n.id)
          ?.assignments.some((assignment) => assignment.target === block.id);
        const gear = assigned ? '' : (known[block.id] ?? '');
        return {
          stereoLane: laneOf.get(block),
          // Lanes reuse block ids; the lane prefix keeps selection to one tile.
          id: laneBlockId(n.id, block.id),
          label: name,
          kind: blockKind(gear, name),
          caption: `${assigned ? 'NAM / IR' : 'TONE3000'} · ${gear ? gearLabel(gear) : 'Model'}`,
          type: gearType(gear),
          drawing: glyphFor(gear, name),
          // Its own switch, or the one for the whole rig it belongs to.
          on: enabled?.value !== 0 && !bypassed(n.id),
          face: createElement(GearIcon, { gear, name }),
          load,
          loadReason:
            load === 'failed'
              ? `${name} could not load its model. Open the preset in Library to get its captures from TONE3000, then play it again.`
              : undefined,
        };
      });
  };
  const sceneGraph = matching?.manifest.oxidal?.graph;
  /** Each scene's effects: after its TONE3000 chain, sounded only in that scene. */
  const sceneEffectIds = sceneBranches.map((n) =>
    sceneGraph ? branchEffects(sceneGraph, n.id) : [],
  );
  const sceneEffectSet = new Set(sceneEffectIds.flat());
  const sceneLanes: RigLaneVM[] = sceneBranches.map((n, index) => {
    const scene = sceneList.find((candidate) => candidate.id === n.id);
    const branch = state.control?.branches?.find(
      (candidate) => candidate.id === n.id,
    );
    const active = branch?.enabled ?? state.control?.scene === scene?.id;
    return {
      // Never a raw id: the scene's name, else the name of the path's tone.
      id: scene?.name ?? branch?.name ?? rigNodeLabel(matching, n.id) ?? 'Path',
      input: String(index + 1),
      name: scene?.name,
      active,
      dim: !active,
      blocks: [
        ...nativeTiles(n),
        ...sceneEffectIds[index]!.flatMap((id) => {
          const fx = nodes.find((node) => node.id === id);
          return fx
            ? [{ ...describeNode(fx).block, id: laneBlockId(fx.id, '') }]
            : [];
        }),
        {
          // A + after the scene's chain, for an effect in this scene.
          id: laneBlockId(END, String(index)),
          label: 'Add',
          kind: blockKind('', ''),
          on: false,
          face: null,
          empty: true,
        },
      ],
    };
  });
  // Presets with effects: a straight chain, or a split into lanes, for the
  // Perform lanes. The rig canvas draws every shape from `canvasRoute`.
  const chainIds =
    !sceneLanes.length && matching?.manifest.oxidal
      ? chainLanes(matching.manifest.oxidal.graph)
      : null;
  const chainNodes = new Set(chainIds?.flat() ?? []);
  // Gain-snapshot scenes feed each parallel lane through `scene-feed-<lane>-<ch>`
  // nodes labelled "<name> send": name the lane after its scene, and dim the
  // lanes the sounding scene does not open.
  const feedName = (index: number) => {
    const label = rigNodeLabel(matching, `scene-feed-${index}-0`);
    return label?.endsWith(' send') ? label.slice(0, -' send'.length) : null;
  };
  const feedOpen = (index: number) =>
    editingSceneGains.some(
      (gain) =>
        gain.value !== 0 && gain.node.startsWith(`scene-feed-${index}-`),
    );
  const snapshotLanes =
    !!editingScene && (chainIds?.length ?? 0) > 1 && feedName(0) !== null;
  const effectLanes: RigLaneVM[] = (chainIds ?? []).map((ids, index) => ({
    id:
      chainIds!.length > 1
        ? ((snapshotLanes ? feedName(index) : null) ?? `Path ${index + 1}`)
        : 'Chain',
    input: chainIds!.length > 1 ? String(index + 1) : 'IN',
    name: snapshotLanes ? (feedName(index) ?? undefined) : undefined,
    active: snapshotLanes ? feedOpen(index) : undefined,
    dim: snapshotLanes ? !feedOpen(index) : undefined,
    blocks: ids
      .flatMap((id) => {
        const n = nodes.find((node) => node.id === id);
        if (!n) return [];
        if (n.kind === 'tone3000') return nativeTiles(n);
        return [{ ...describeNode(n).block, id: laneBlockId(n.id, '') }];
      })
      .concat({
        // Always a + after the last block, for an effect at the end.
        id: laneBlockId(END, String(index)),
        label: 'Add',
        kind: blockKind('', ''),
        on: false,
        face: null,
        empty: true,
      }),
  }));
  // The rig canvas draws the whole routing tree, scene lanes included.
  const mixRoute = matching && sceneMixRoute(matching.manifest);
  const fullRoute =
    mixRoute ??
    (matching?.manifest.oxidal
      ? chainRoute(matching.manifest.oxidal.graph)
      : null);
  const sceneAt = fullRoute ? sceneSplitIndex(fullRoute, sceneBranchIds) : -1;
  const sceneStep = fullRoute?.[sceneAt];
  const sceneCanvas: SceneLanes | null =
    sceneStep && typeof sceneStep !== 'string'
      ? {
          split: sceneStep.split,
          names: sceneBranchIds.map(
            (id) =>
              sceneList.find((scene) => scene.id === id)?.name ??
              sceneBranchDefs(matching).find((branch) => branch.id === id)
                ?.name ??
              rigNodeLabel(matching, id) ??
              'Path',
          ),
          enabled: sceneBranchIds.map(
            (id) =>
              state.control?.branches?.find((branch) => branch.id === id)
                ?.enabled,
          ),
          sounding: (() => {
            const at = sceneLanes.findIndex((lane) => lane.active);
            return at < 0 ? null : at;
          })(),
        }
      : null;
  const editable =
    !mixRoute && !!fullRoute && (!sceneBranchIds.length || sceneAt >= 0);
  /** What the one chain renderer draws: the route, or for any other shape the
   * graph folded into paths for drawing only. */
  const drawnGraph = matching?.manifest.oxidal
    ? (fullRoute ?? graphRoute(matching.manifest.oxidal.graph))
    : null;
  const canvasRoute: IdStep[] | null =
    drawnGraph &&
    withLiveGains(
      drawnGraph,
      (node, port) =>
        state.control?.controls.find(
          ({ target }) =>
            target.kind === 'merge' &&
            target.node === node &&
            target.port === port,
        )?.value,
      sceneCanvas?.split,
    );
  /** Nodes the canvas draws as their own tiles, with the routing row: every
   * block of an editable route. A drawing-only canvas leaves out a TONE3000
   * block whose blocks are not known yet: its models stay listed in the panel. */
  const canvasIds = stepIds(canvasRoute ?? []).filter(
    (id) =>
      editable ||
      !!mixRoute ||
      nodes.find((n) => n.id === id)?.kind !== 'tone3000' ||
      nativeTiles(nodes.find((n) => n.id === id)!).length > 0,
  );
  /** Every block of the chain in route order, whatever its shape: Perform's
   * scene cards list them with their on/off state (C2). */
  const chainBlocks: RigBlockVM[] = (
    canvasRoute ? stepIds(canvasRoute) : nodes.map((n) => n.id)
  ).flatMap((id) => {
    const node = nodes.find((n) => n.id === id);
    if (!node || /-(mono|stereo)$/.test(id)) return [];
    // A TONE3000 block lists its models as the chain map draws them, with
    // their own kind (amp, cab, pedal); unknown models fall back to the block.
    const tiles =
      node.kind === 'tone3000' ? nativeTiles(node).filter((t) => !t.empty) : [];
    return tiles.length ? tiles : [describeNode(node).block];
  });
  const lanedNodes = new Set([
    ...canvasIds,
    // Mono adapters belong to their effect's tile, never a tile of their own.
    ...(canvasIds.length
      ? nodes.filter((n) => /-(mono|stereo)$/.test(n.id))
      : []
    ).map((n) => n.id),
  ]);
  const inLane = !!selected && lanedNodes.has(selected.id);
  const selectedBranch = routeBranchOf(
    matching?.manifest.oxidal
      ? chainRoute(matching.manifest.oxidal.graph)
      : null,
    selected?.id ?? '',
  );
  /** Where the selected block sits in the route, and the splits around it. */
  const selectedSpot = editable
    ? routeSpot(fullRoute, selected?.id ?? '')
    : null;
  /** The selected block is on a scene's path (its tone stays first there). */
  const selectedInScene =
    !!sceneCanvas &&
    !!selectedSpot?.owners.some((o) => o.split === sceneCanvas.split);
  /** Move ◀ / Move ▶ stop at the ends of the chain. Next to a scene's tone
   * Move ◀ steps out ahead of the scenes; the tone itself never moves. */
  const place = (() => {
    if (!selectedSpot) return { first: true, last: true };
    const top = !selectedSpot.owners.length;
    return {
      first: top && selectedSpot.index === 0,
      last: top && selectedSpot.index === selectedSpot.length - 1,
    };
  })();
  /** A lane tile's node, and its block for a TONE3000 node ('' for an effect). */
  const laneTarget = (laneBlock: string) => {
    if (laneBlock.startsWith(laneBlockId(END, '')))
      return { node: END, block: laneBlock.slice(laneBlockId(END, '').length) };
    const node = nodes.find((n) => laneBlock.startsWith(laneBlockId(n.id, '')));
    return node
      ? {
          node: node.id,
          block: laneBlock.slice(laneBlockId(node.id, '').length),
        }
      : null;
  };
  const selectedLaneTile =
    selected && lanedNodes.has(selected.id)
      ? laneBlockId(
          selected.id,
          selected.kind === 'tone3000' ? nativeTarget : '',
        )
      : undefined;
  /** Every split in the route but the scenes, outermost first, for the split row. */
  const routeSplits = (function collect(
    steps: NonNullable<typeof fullRoute>,
  ): Exclude<NonNullable<typeof fullRoute>[number], string>[] {
    return steps.flatMap((step) =>
      typeof step === 'string'
        ? []
        : [step, ...step.branches.flatMap((branch) => collect(branch))],
    );
  })(fullRoute ?? []).filter((split) => split.split !== sceneCanvas?.split);
  // Perform: the sounding scene's blocks and effects as switches, scene pads
  // above, the preset pads below. A Hold effect's tile engages and releases the
  // hold; any other effect's tile switches it in and out.
  // Only Oxidal Hold's tile engages its hold. Echo also has a Hold control,
  // but its tile switches Echo in and out; its hold has a separate switch.
  const holdOf = (node: string) =>
    /^urn:oxidal:plugin:hold#/.test(
      matching?.manifest.oxidal?.lv2.find(
        (p) => p.id === nodes.find((n) => n.id === node)?.instance,
      )?.pluginUri ?? '',
    )
      ? state.control?.controls.find(
          (c) =>
            c.target.kind === 'lv2' &&
            c.target.node === node &&
            c.target.symbol === 'hold',
        )
      : undefined;
  /** What switches a capture in and out; first the switch that has it off. */
  const nativeSwitch = (node: string, block: string) =>
    bypassed(node) ??
    state.control?.controls.find(
      (c) =>
        c.target.kind === 'native' &&
        c.target.node === node &&
        c.target.parameter === `block:${block}:enabled`,
    );
  // The sounding scene's lane is the path its levels open, not the path named
  // like it: a duplicated or copied scene has its own id but no path of its own.
  const activeSceneLane =
    sceneLanes[soundingLane(soundingScene, sceneBranchDefs(matching))] ??
    sceneLanes[0];
  const stageSource = activeSceneLane
    ? [activeSceneLane]
    : snapshotLanes && effectLanes.some((lane) => !lane.dim)
      ? effectLanes.filter((lane) => !lane.dim)
      : effectLanes;
  const stageLanes: RigLaneVM[] = stageSource.map((lane, _, all) => ({
    ...lane,
    tag: all.length > 1 ? (snapshotLanes ? lane.id : lane.input) : undefined,
    blocks: lane.blocks
      .filter((b) => !b.empty)
      .map((b) => {
        const hold = holdOf(laneTarget(b.id)?.node ?? '');
        return hold ? { ...b, on: hold.value === hold.maximum } : b;
      }),
  }));
  // Starting another preset covers the Rig; starting an edit's new version
  // keeps the chain in view while the bar says the change is being applied.
  const performSwitching =
    switching || (state.phase === 'starting' && !applying);
  return {
    state,
    running,
    draft,
    structureDisabled,
    nodes,
    selected,
    selectedPluginUri,
    stageRole,
    controls,
    currentSave,
    changed,
    nativeLoad,
    modelChange,
    modelPending,
    unavailable,
    measuring,
    disabled,
    protected: protect,
    controlsHeld,
    nativeModels,
    slots,
    wholeNative,
    eqBlocks,
    nativeTarget,
    selectedToneId,
    selectedCapture,
    eqBlock,
    selectedModel,
    visibleControls,
    saveStale,
    scale,
    describeNode,
    selectedView,
    selectedSheet,
    sceneList,
    soundingScene,
    draftScene,
    editingScene,
    editingSceneGains,
    drafts,
    addedScenes,
    draftCount,
    editingBase,
    sceneMixChanged,
    sceneMix,
    sceneBranches,
    nativeTiles,
    sceneEffectIds,
    sceneEffectSet,
    sceneLanes,
    chainIds,
    chainNodes,
    effectLanes,
    lanedNodes,
    inLane,
    selectedBranch,
    editable,
    sceneMixRouting: !!mixRoute,
    place,
    laneTarget,
    selectedLaneTile,
    fullRoute,
    canvasRoute,
    routeSplits,
    sceneCanvas,
    selectedSpot,
    selectedInScene,
    holdOf,
    nativeSwitch,
    stageLanes,
    chainBlocks,
    performSwitching,
  };
}
