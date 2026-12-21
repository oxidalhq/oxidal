// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { IdStep } from '../../rigChain';
import type { RouteAt } from '../../rigRoute';

/**
 * Drawing a stereo or routed TONE3000 block inside a rig route. The block is
 * one route step; the drawing shows its lanes in signal order: blocks before
 * the split, the Left and Right chains (a split when stereo), blocks after
 * the merge. Drawn ids carry a lane suffix so a lane draws its own tiles.
 * @see docs/native-tone3000.md
 */
export const NATIVE_STEREO = '~stereo';
const NATIVE_LANE_SUFFIXES = [
  ['~H', 'head'],
  ['~L', 'left'],
  ['~R', 'right'],
  ['~T', 'tail'],
] as const;
export type NativeLane = (typeof NATIVE_LANE_SUFFIXES)[number][1];
const suffix = (lane: NativeLane) =>
  NATIVE_LANE_SUFFIXES.find(([, name]) => name === lane)![0];

/** The lanes a TONE3000 block draws, when it draws more than one line of tiles. */
export type NativeLanes = { head: boolean; right: boolean; tail: boolean };

/** A drawn id's TONE3000 block id and lane, or the id unchanged with no lane. */
export function nativeLaneOf(drawnId: string): {
  id: string;
  lane: NativeLane | null;
} {
  const found = NATIVE_LANE_SUFFIXES.find(([s]) => drawnId.endsWith(s));
  return found
    ? { id: drawnId.slice(0, -found[0].length), lane: found[1] }
    : { id: drawnId, lane: null };
}

/**
 * Expand every stereo or routed TONE3000 step of `route`. `toRoute` maps a
 * drawn position back to the route: positions inside an expanded block are
 * not route positions (null), later ones shift back by the extra steps.
 */
export function expandNativeLanes(
  route: IdStep[],
  routed: ReadonlyMap<string, NativeLanes>,
): { drawn: IdStep[]; toRoute: (at: RouteAt) => RouteAt | null } {
  // Drawn positions inside an expanded block, per drawn list (`split|path`).
  const inside = new Map<string, Set<number>>();
  const expand = (steps: IdStep[], list: string): IdStep[] => {
    const out: IdStep[] = [];
    for (const step of steps) {
      if (typeof step !== 'string') {
        out.push({
          ...step,
          branches: step.branches.map((b, path) =>
            expand(b, `${step.split}|${path}`),
          ),
        });
        continue;
      }
      const lanes = routed.get(step);
      if (!lanes) {
        out.push(step);
        continue;
      }
      const pieces: IdStep[] = [
        ...(lanes.head ? [`${step}${suffix('head')}`] : []),
        lanes.right
          ? {
              split: `${step}${NATIVE_STEREO}`,
              merge: `${step}${NATIVE_STEREO}`,
              gains: [1, 1],
              branches: [
                [`${step}${suffix('left')}`],
                [`${step}${suffix('right')}`],
              ],
            }
          : `${step}${suffix('left')}`,
        ...(lanes.tail ? [`${step}${suffix('tail')}`] : []),
      ];
      const set = inside.get(list) ?? new Set<number>();
      for (let i = 1; i < pieces.length; i += 1) set.add(out.length + i);
      if (set.size) inside.set(list, set);
      out.push(...pieces);
    }
    return out;
  };
  const drawn = routed.size ? expand(route, 'null|0') : route;
  const toRoute = (at: RouteAt): RouteAt | null => {
    const skip = inside.get(`${at.split}|${at.path}`);
    if (!skip) return at;
    if (skip.has(at.index)) return null;
    let before = 0;
    for (const i of skip) if (i < at.index) before += 1;
    return { ...at, index: at.index - before };
  };
  return { drawn, toRoute };
}
