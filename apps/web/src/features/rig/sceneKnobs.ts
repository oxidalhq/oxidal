// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { RigAudioAction, RigAudioState, RigDocument } from '../../api';
import { MAX_SCENE_CONTROLS } from '../../sceneEdit';
import { readScenes, writeScenes } from '../../sceneFormat';

type Control = NonNullable<RigAudioState['control']>;
type SceneKnob = NonNullable<Control['scene_knobs']>[number];

/** The same change, for every scene of the preset. */
export function forEveryScene(action: RigAudioAction): RigAudioAction {
  switch (action.kind) {
    case 'control':
      return {
        ...action,
        command: { scope: 'all_scenes', ...action.command },
      };
    case 'authoring':
      return {
        ...action,
        command: { scope: 'all_scenes', ...action.command },
      };
    case 'restore_plugin_defaults':
    case 'apply_block_settings':
      return { ...action, command: { ...action.command, all_scenes: true } };
    default:
      return action;
  }
}

type Row = { node: string };
type SceneRows = {
  id: string;
  controls?: (Row & { symbol: string; value: number })[];
  native_controls?: (Row & { parameter: string; value: number })[];
  bypass?: (Row & { value: boolean })[];
};
function put<T extends Row>(
  rows: T[] | undefined,
  same: (row: T) => boolean,
  row: T,
): T[] {
  const list = rows ?? [];
  return list.some(same)
    ? list.map((old) => (same(old) ? row : old))
    : [...list, row];
}

/**
 * The preset with the unsaved changes that belong to some of its scenes, as
 * the device's own Save writes them. A chain edit starts from this, so adding
 * a block does not lose what was turned in another scene.
 */
export function withSceneKnobs(
  document: RigDocument,
  knobs: SceneKnob[] | undefined,
): RigDocument {
  if (!knobs?.length) return document;
  const manifest = structuredClone(document.manifest);
  const scenes = readScenes<{ scenes: SceneRows[] }>(manifest);
  if (!scenes) return document;
  for (const { target, values } of knobs)
    for (const scene of scenes.scenes) {
      const value = values.find((v) => v.scene === scene.id)?.value;
      if (value === undefined) continue;
      if (target.kind === 'lv2')
        scene.controls = put(
          scene.controls,
          (c) => c.node === target.node && c.symbol === target.symbol,
          { node: target.node, symbol: target.symbol, value },
        );
      else if (target.kind === 'native')
        scene.native_controls = put(
          scene.native_controls,
          (c) => c.node === target.node && c.parameter === target.parameter,
          { node: target.node, parameter: target.parameter, value },
        );
      else if (target.kind === 'bypass')
        scene.bypass = put(scene.bypass, (b) => b.node === target.node, {
          node: target.node,
          value: value === 1,
        });
    }
  writeScenes(manifest, scenes);
  return { ...document, manifest };
}

const named = (names: string[]) =>
  names.length < 2
    ? names.join('')
    : names.slice(0, -1).join(', ') + ' and ' + names.at(-1)!;

/**
 * What to say about a block's knobs that cannot differ between scenes, or
 * null when each of them can.
 */
export function sharedNote(
  control: Pick<Control, 'scenes' | 'scene_knobs'>,
  knobs: { label: string; own: boolean }[],
): string | null {
  const shared = knobs.filter((k) => !k.own).map((k) => k.label);
  if (!shared.length) return null;
  const own = knobs.filter((k) => k.own).map((k) => k.label);
  const first = control.scenes?.scenes[0];
  const listed = [
    ...(first?.controls ?? []).map((c) => c.node + ':' + c.symbol),
    ...(first?.native_controls ?? []).map((c) => c.node + ':' + c.parameter),
  ];
  const joined = new Set(listed);
  for (const { target } of control.scene_knobs ?? [])
    if (target.kind === 'lv2') joined.add(target.node + ':' + target.symbol);
    else if (target.kind === 'native')
      joined.add(target.node + ':' + target.parameter);
  if (joined.size >= MAX_SCENE_CONTROLS)
    return `Scenes already hold ${MAX_SCENE_CONTROLS} knobs, the most a preset can save. ${named(shared)} ${shared.length === 1 ? 'changes' : 'change'} every scene.`;
  if (!own.length) return 'These knobs change every scene.';
  return own.length < shared.length
    ? `Only ${named(own)} can differ between scenes.`
    : `${named(shared)} ${shared.length === 1 ? 'changes' : 'change'} every scene.`;
}
