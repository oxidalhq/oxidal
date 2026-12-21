// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { getList, isSplit, locate, type Split, tidy } from '../lib/route';
import type { RouteAt } from '../lib/route-graph';
import type { BlockModel } from '../widgets/block-editor';
import { mapSplits, type Route, type Sound } from './session-model';

// Keep the scene overrides aligned with the physical order of the paths.
export function editPath(
  sound: Sound,
  owner: Split<BlockModel>,
  index: number,
  operation: 'copy' | 'remove',
): Sound {
  const copies = new Map<string, string>();
  function clone(list: Route): Route {
    return list.map((step) => {
      const id = crypto.randomUUID();
      copies.set(step.id, id);
      return isSplit(step)
        ? { ...step, id, branches: step.branches.map(clone) }
        : { ...step, id, label: step.label + ' copy' };
    });
  }
  const copy = operation === 'copy';
  function change<T>(items: T[], value: T): T[] {
    const result = items.slice();
    if (copy) result.splice(index + 1, 0, value);
    else result.splice(index, 1);
    return result;
  }
  const levels = (list: number[]) =>
    change(
      owner.branches.map((_, i) => list[i] ?? 0),
      list[index] ?? 0,
    );
  const route = tidy(
    mapSplits(sound.route, (s) =>
      s.id !== owner.id
        ? s
        : {
            ...s,
            branches: change(s.branches, copy ? clone(s.branches[index]!) : []),
            levels: levels(s.levels ?? []),
            names:
              s.names &&
              change(
                s.names,
                (s.names[index] || 'Path ' + (index + 1)) + ' copy',
              ),
          },
    ),
  );
  const retained = new Set<string>();
  function collect(list: Route) {
    for (const step of list) {
      retained.add(step.id);
      if (isSplit(step)) step.branches.forEach(collect);
    }
  }
  collect(route);
  function sync<T>(values: Record<string, T>): Record<string, T> {
    const next: Record<string, T> = {};
    for (const [id, v] of Object.entries(values)) {
      if (retained.has(id)) next[id] = v;
      const duplicate = copies.get(id);
      if (duplicate) next[duplicate] = structuredClone(v);
    }
    return next;
  }
  const balance = sync(sound.balance ?? {});
  const sides = balance[owner.id];
  if (sides)
    balance[owner.id] = change(
      sides,
      sides[index] ?? { pan: 0, invert: false },
    );
  return {
    ...sound,
    ...(sound.balance ? { balance } : {}),
    route,
    scenes: sound.scenes.map((scene) => {
      const next = sync(scene.levels);
      if (next[owner.id]) next[owner.id] = levels(next[owner.id]!);
      return {
        ...scene,
        on: sync(scene.on),
        values: sync(scene.values ?? {}),
        levels: next,
      };
    }),
  };
}

// Match routeStep and routePathStep in apps/web/src/rigRoute.ts for unprotected paths.
// The destination is an insertion point in the route before the move.
export function moveTarget(
  route: Route,
  id: string,
  direction: 'left' | 'right' | 'up' | 'down',
): RouteAt | null {
  const from = locate(route, id);
  if (!from) return null;
  const { path, index } = from;
  const parent = path.slice(0, -2);
  const fork = path.at(-2);
  if (direction === 'up' || direction === 'down') {
    if (fork === undefined) return null;
    const owner = getList(route, parent)[fork];
    const branch = path.at(-1)! + (direction === 'up' ? -1 : 1);
    const lane = owner && isSplit(owner) && owner.branches[branch];
    return lane
      ? { path: [...parent, fork, branch], index: Math.min(index, lane.length) }
      : null;
  }
  const right = direction === 'right';
  const to = index + (right ? 1 : -1);
  const next = getList(route, path)[to];
  if (!next)
    return fork === undefined
      ? null
      : { path: parent, index: fork + Number(right) };
  if (isSplit(next)) {
    const lane = next.branches[0];
    return lane
      ? { path: [...path, to, 0], index: right ? 0 : lane.length }
      : null;
  }
  return { path, index: to + Number(right) };
}
