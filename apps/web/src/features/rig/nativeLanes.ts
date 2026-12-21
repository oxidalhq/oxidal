// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Player-facing names for the lanes of a native TONE3000 rig, and the label
 * suffix the device writes on block controls. Oxidal lane codes are its own:
 * 0 Left and 1 Right as before TONE3000 0.0.14, 2 and 3 for the blocks shared
 * before the split and after the merge. Never upstream's lane index.
 * @see docs/native-tone3000.md
 */
const NATIVE_LANE_NAMES = [
  'Left chain',
  'Right chain',
  'Before the split',
  'After the merge',
] as const;

/** The name of a native insertion slot's lane, by Oxidal lane code. */
export function laneName(code: number): string {
  return NATIVE_LANE_NAMES[code] ?? 'Unknown chain';
}

/** ` · left · enabled` and friends, as the device labels a block's power switch. */
export const BLOCK_ENABLED_SUFFIX =
  / · (?:left|right|before the split|after the merge) · enabled$/;
/** The same suffix where the lane part may be absent. */
export const BLOCK_ENABLED_SUFFIX_OPTIONAL_LANE =
  /(?: · (?:left|right|before the split|after the merge))? · enabled$/;
