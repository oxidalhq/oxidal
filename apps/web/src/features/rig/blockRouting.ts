// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { canRemoveSceneMixBlock, MAX_PATHS } from '../../rigRoute';
import type { RigViewProps } from './useMixedRigSession';

/** Why the routing actions are unavailable for this block, or null. */
const SCENE_PATH =
  'Each scene is one path. Add or remove scenes with the scene pads.';
const SCENE_TONE =
  'A scene’s tone starts its path. Split here on an effect after it.';
const PATH_LIMIT = `A split holds up to ${MAX_PATHS} paths.`;
const NOT_EDITABLE = 'This preset’s routing cannot be edited here.';
const SERIAL = 'Split here to make this block one of two paths.';

/** What can be moved, split or removed for the selected block, and why not. */
export function blockRouting(
  { matching }: RigViewProps['rig'],
  vm: RigViewProps['vm'],
) {
  const { editable, sceneCanvas, selected, selectedInScene, selectedSpot } = vm;
  if (!selected) return null;
  /** The split nearest the block, and whether it is the scene lanes. */
  const owner = selectedSpot?.owners.at(-1);
  const sceneOwner = !!owner && owner.split === sceneCanvas?.split;
  const sceneTone = selectedInScene && sceneOwner && selectedSpot!.index === 0;
  const movable =
    editable && !sceneTone && ['lv2', 'tone3000'].includes(selected.kind);
  const removable =
    movable ||
    (vm.sceneMixRouting &&
      !!matching &&
      canRemoveSceneMixBlock(matching.manifest, selected.id));
  const inSplit = editable && !!owner && !sceneOwner;
  const full = inSplit && owner!.paths >= MAX_PATHS;
  const why = !editable
    ? NOT_EDITABLE
    : sceneTone
      ? SCENE_TONE
      : sceneOwner
        ? SCENE_PATH
        : !inSplit
          ? SERIAL
          : full
            ? PATH_LIMIT
            : '';
  return {
    owner,
    sceneOwner,
    movable,
    removable,
    routable: editable && !sceneTone,
    inSplit,
    full,
    why,
  };
}
