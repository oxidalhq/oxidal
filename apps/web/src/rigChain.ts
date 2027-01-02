// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import {
  glyphFor,
  type GlyphKey,
  glyphs,
} from '@oxidal/design-system/lib/block-glyphs';
import type { BlockReading } from '@oxidal/design-system/lib/block-readings';
import type { OxidalEffectId } from '@oxidal/design-system/lib/oxidal-art';
import type { BlockBrand } from '@oxidal/design-system/widgets/focus-card';

import { SILENT_GAIN } from './lib/panLabel.ts';

/**
 * Engine-neutral chain view model shared by native, hybrid and LV2 rigs.
 * @see docs/interface.md
 */
/** LED category shared with footswitch LEDs; never used as a fill. */
export type BlockKind =
  'amp' | 'pedal' | 'cab' | 'time' | 'mod' | 'lv2' | 'other';

export interface RigBlockVM {
  id: string;
  label: string;
  caption?: string;
  preview?: string;
  readings?: BlockReading[];
  /** Every main control, when that is more than the readings. */
  knobs?: BlockReading[];
  kind: BlockKind;
  on: boolean;
  /** Model artwork or gear glyph drawn inside the tile face. */
  face: ReactNode;
  cover?: ReactNode;
  /** One or two words for what it is, such as Full rig, Cab or Reverb. */
  type?: string;
  brand?: BlockBrand;
  /** A capture's NAM size, or an effect's maker. */
  detail?: string;
  photo?: string;
  drawing?: GlyphKey;
  art?: OxidalEffectId;
  unsaved?: boolean;
  /** A capture that plays at the level it was recorded at. */
  matched?: boolean;
  /** Its model is still loading, or could not be loaded (the engine's word). */
  load?: 'loading' | 'failed';
  /** Why it failed, in plain words, for the tile's tooltip. */
  loadReason?: string;
  /** Playing-scene colour, supplied only for blocks in the sounding lane. */
  tint?: string;
  /**
   * Whether sound passes through it now, bypassed or not. Set only when a
   * scene plays or its path is off.
   */
  heard?: boolean;
  /** An empty slot: drawn as a + tile where a block can be added. */
  empty?: boolean;
  /**
   * In a stereo or routed TONE3000 chain: the lane the block is in. `head`
   * runs before the split into Left and Right, `tail` after they merge.
   */
  stereoLane?: 'head' | 'left' | 'right' | 'tail';
}

export interface RigLaneVM {
  id: string;
  input: string;
  /** A short tag when a screen shows several lanes together, such as L or R. */
  tag?: string;
  blocks: RigBlockVM[];
  /** Shown but not sounding, such as another scene's branch. */
  dim?: boolean;
  /** This lane currently contributes signal to the sounding scene. */
  active?: boolean;
  /** A readable name for a branch lane, such as the scene it belongs to. */
  name?: string;
}

/** LED family follows the block's glyph, so an LV2 delay lights like a delay. */
export function blockKind(gear: string, name = '', format?: string): BlockKind {
  if (format === 'ir') return 'cab';
  return glyphs[glyphFor(gear, name)].kind;
}

type Graph = {
  nodes: {
    id: string;
    kind: string;
    inputGains?: number[] | null;
    inputDelays?: number[] | null;
  }[];
  edges?: {
    from: { node: string; port: number };
    to: { node: string; port: number };
  }[];
};

/**
 * True only for a player-facing sound block. Split, merge and gain nodes are
 * routing machinery: the chain draws their wires but never offers them as gear.
 * @see docs/interface.md
 */
export function isRigBlockNode(node: Graph['nodes'][number]): boolean {
  return node.kind === 'tone3000' || node.kind === 'lv2';
}

/** A graph read as a routing tree of block ids (7.26). */
export type IdStep =
  | string
  | {
      /** Shared id of the `-left`/`-right` split and merge node pairs. */
      split: string;
      merge: string;
      /** Merge input gains per branch, read from the left merge. */
      gains: number[];
      /** Right merge gains, only when they differ (a panned path). */
      rightGains?: number[];
      /** How long each path is held back, in milliseconds, when one is. */
      delays?: number[];
      branches: IdStep[][];
    };

/** The split with this id, at any depth. */
export function findSplit(
  steps: IdStep[] | null,
  id?: string,
): Exclude<IdStep, string> | undefined {
  for (const step of steps ?? []) {
    if (typeof step === 'string') continue;
    if (step.split === id) return step;
    for (const branch of step.branches) {
      const inner = findSplit(branch, id);
      if (inner) return inner;
    }
  }
  return undefined;
}

/** The route with the path gains now sounding, for drawing only: a level or
 * pan moved since the last save shows at once. `gain` reads one merge input,
 * or undefined where the rig has no live value. Scene lanes keep theirs, as
 * their gains switch scenes and are not a mix. */
export function withLiveGains(
  route: IdStep[],
  gain: (node: string, port: number) => number | undefined,
  scenes?: string,
): IdStep[] {
  return route.map((step) => {
    if (typeof step === 'string') return step;
    const branches = step.branches.map((b) => withLiveGains(b, gain, scenes));
    if (step.split === scenes) return { ...step, branches };
    const side = (name: string, saved: number[]) =>
      saved.map((g, port) => gain(`${step.merge}-${name}`, port) ?? g);
    return {
      ...step,
      branches,
      gains: side('left', step.gains),
      rightGains: side('right', step.rightGains ?? step.gains),
    };
  });
}

/** Whether a path of a split is turned off on both sides. */
export function pathOff(
  split: { gains: number[]; rightGains?: number[] },
  path: number,
) {
  const left = split.gains[path] ?? 1;
  const right = split.rightGains?.[path] ?? left;
  return Math.max(Math.abs(left), Math.abs(right)) <= SILENT_GAIN;
}

/**
 * The blocks no sound gets out of: every block on a path that is turned off on
 * both sides, or that belongs to a scene other than the playing one.
 */
export function silentBlocks(
  route: IdStep[],
  scenes?: { split: string; enabled?: (boolean | undefined)[] } | null,
): Set<string> {
  const all = (steps: IdStep[]): string[] =>
    steps.flatMap((s) =>
      typeof s === 'string' ? [s] : s.branches.flatMap(all),
    );
  const quiet = new Set<string>();
  for (const step of route) {
    if (typeof step === 'string') continue;
    step.branches.forEach((branch, path) => {
      const off =
        step.split === scenes?.split
          ? scenes.enabled?.[path] === false
          : pathOff(step, path);
      for (const id of off ? all(branch) : silentBlocks(branch, scenes))
        quiet.add(id);
    });
  }
  return quiet;
}

/**
 * A preset's graph as a routing tree, read along the left channel: blocks in
 * order, with each split holding its branches (any number, nested, or empty for
 * a dry path) until the merge they all join. Mono adapters are skipped. Null for
 * any other shape, or when a split/merge lacks its right-channel twin, so an
 * imported topology is never rewritten by an editor that cannot represent it.
 * @see docs/interface.md
 */
export function chainRoute(
  graph: Graph,
  readSceneMixPairs = false,
): IdStep[] | null {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const kind = (id: string) => nodes.get(id)?.kind;
  const edges = graph.edges ?? [];
  const from = (id: string) => edges.filter((e) => e.from.node === id);
  const sources = (id: string) =>
    new Set(edges.filter((e) => e.to.node === id).map((e) => e.from.node));
  const adapter = (id: string) => /-(mono|stereo)$/.test(id);
  const branches = (id: string) =>
    kind(id) === 'split' && !adapter(id) && from(id).length > 1;
  const joins = (id: string) =>
    kind(id) === 'merge' && !adapter(id) && sources(id).size > 1;
  const block = (id: string) => ['tone3000', 'lv2'].includes(kind(id) ?? '');
  const next = (id: string) => from(id).find((e) => e.from.port === 0)?.to.node;
  const pair = (id: string) => {
    // Factory snapshots use a numbered pair around the per-path send gains.
    if (readSceneMixPairs && /^(scene-input|scene-return)-0$/.test(id)) {
      const base = id.slice(0, -2);
      return kind(`${base}-1`) === kind(id) ? base : null;
    }
    const base = id.endsWith('-left') ? id.slice(0, -'-left'.length) : null;
    return base && nodes.has(`${base}-right`) ? base : null;
  };
  let guard = 0;
  function seq(
    start: string | undefined,
  ): { steps: IdStep[]; stop: string } | null {
    const steps: IdStep[] = [];
    let id = start;
    while (id && guard++ < 4096) {
      if (id === 'out' || kind(id) === 'output' || joins(id))
        return { steps, stop: id };
      if (branches(id)) {
        const split = pair(id);
        const ports = from(id).sort((a, b) => a.from.port - b.from.port);
        const read = ports.map((e) => seq(e.to.node));
        const join = read[0]?.stop;
        if (!split || !join || read.some((r) => !r || r.stop !== join))
          return null;
        const merge = pair(join);
        if (!merge || !joins(join)) return null;
        const gains = nodes.get(join)?.inputGains ?? [];
        const delays = nodes.get(join)?.inputDelays;
        const rightNode =
          readSceneMixPairs && join === 'scene-return-0'
            ? 'scene-return-1'
            : `${merge}-right`;
        const right = nodes.get(rightNode)?.inputGains ?? gains;
        const left = ports.map((_, i) => gains[i] ?? 1);
        const rightGains = ports.map((_, i) => right[i] ?? left[i]!);
        steps.push({
          split,
          merge,
          gains: left,
          ...(rightGains.some((g, i) => g !== left[i]) ? { rightGains } : {}),
          ...(delays?.some((d) => d > 0)
            ? { delays: ports.map((_, i) => delays[i] ?? 0) }
            : {}),
          branches: read.map((r) => r!.steps),
        });
        id = next(join);
        continue;
      }
      if (block(id)) steps.push(id);
      id = next(id);
    }
    return null;
  }
  const top = seq(next('in'));
  return top && (top.stop === 'out' || kind(top.stop) === 'output')
    ? top.steps
    : null;
}

/** Every input-to-output path through a routing tree, as lanes of block ids. */
export function routePaths<T>(
  steps: (T | { branches: (T | object)[][] })[],
  isSplit: (step: unknown) => step is { branches: unknown[][] },
): T[][] {
  let acc: T[][] = [[]];
  for (const step of steps) {
    if (isSplit(step)) {
      const sub = step.branches.flatMap((b) =>
        routePaths(b as typeof steps, isSplit),
      );
      acc = acc.flatMap((p) => sub.map((s) => [...p, ...s]));
    } else acc = acc.map((p) => [...p, step as T]);
  }
  return acc;
}

const isIdSplit = (step: unknown): step is Exclude<IdStep, string> =>
  typeof step === 'object' && step !== null && 'branches' in step;

/** Lanes the chain view can draw: at most this many paths. */
const MAX_CHAIN_LANES = 16;

/**
 * The blocks of a preset's graph as chain lanes: one per input-to-output path
 * through its routing tree (shared blocks repeat in each lane). Null when the
 * graph is not a routing tree or has too many paths to draw as lanes.
 * @see docs/interface.md
 */
export function chainLanes(graph: Graph): string[][] | null {
  const route = chainRoute(graph);
  if (!route) return null;
  const lanes = routePaths<string>(route, isIdSplit);
  return lanes.length <= MAX_CHAIN_LANES ? lanes : null;
}

/** One split that holds a block, with the path the block is on. */
export type SpotOwner = {
  split: string;
  merge: string;
  paths: number;
  path: number;
};

/**
 * Where block `id` sits in a routing tree: its index in the list that holds
 * it, that list's length, and every split around it, outermost first. Null
 * when the block is not in the tree. Moves and their disabled states use it.
 * @see docs/interface.md
 */
export function routeSpot(
  route: IdStep[] | null,
  id: string,
): { index: number; length: number; owners: SpotOwner[] } | null {
  const look = (
    steps: IdStep[],
    owners: SpotOwner[],
  ): ReturnType<typeof routeSpot> => {
    for (const [index, s] of steps.entries()) {
      if (s === id) return { index, length: steps.length, owners };
      if (typeof s !== 'string')
        for (const [path, b] of s.branches.entries()) {
          const found = look(b, [
            ...owners,
            {
              split: s.split,
              merge: s.merge,
              paths: s.branches.length,
              path,
            },
          ]);
          if (found) return found;
        }
    }
    return null;
  };
  return route ? look(route, []) : null;
}

/** The signal connection immediately after a visible block. @see docs/interface.md */
export function routeAfter(route: IdStep[] | null, id: string) {
  const spot = routeSpot(route, id);
  if (!spot) return null;
  const owner = spot.owners.at(-1);
  return {
    split: owner?.split ?? null,
    path: owner?.path ?? 0,
    index: spot.index + 1,
  };
}

/** Whether block `id` sits inside a split's branch: that split's path count,
 * its merge node base and the path's merge port. */
export function routeBranchOf(route: IdStep[] | null, id: string) {
  type Found = { paths: number; merge: string; port: number } | null;
  const look = (steps: IdStep[], owner: Found): Found | undefined => {
    for (const s of steps) {
      if (s === id) return owner;
      if (typeof s !== 'string')
        for (const [port, b] of s.branches.entries()) {
          const found = look(b, {
            paths: s.branches.length,
            merge: s.merge,
            port,
          });
          if (found !== undefined) return found;
        }
    }
    return undefined;
  };
  const owner = route ? look(route, null) : undefined;
  return {
    found: owner !== undefined,
    paths: owner?.paths ?? 0,
    merge: owner?.merge ?? '',
    port: owner?.port ?? 0,
  };
}
