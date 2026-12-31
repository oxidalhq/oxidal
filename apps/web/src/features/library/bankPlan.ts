// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { RigAudioState, RigPage, SetOrder } from '../../api';
import type { BankEntry } from '../../presetChoices';

// The worker returns alternatives without the playing rig. Reinsert it
// before planning so that a recall never moves a rig to another render lane.
export function configuredOrder(config: RigAudioState['configured']) {
  if (!config) return [];
  const ids = (config.prepared ?? []).map((p) => p.revision);
  ids.splice(config.active_position ?? 0, 0, config.revision);
  return ids;
}

/** Every preset in the bank, in the order the render lanes take them. */
function renderOrder(bank: readonly BankEntry[]) {
  if (bank.length === 32) {
    // Spread the adjacent rigs, page changes and 7A/8B tails across four lanes.
    return [
      0, 1, 2, 3, 5, 4, 7, 8, 10, 6, 12, 11, 13, 9, 15, 17, 16, 14, 22, 20, 18,
      19, 25, 23, 21, 24, 28, 26, 27, 30, 31, 29,
    ].map((i) => bank[i]!.revision);
  }
  const ordered = [...bank]
    .sort((a, b) => Number(b.pinned) - Number(a.pinned))
    .map((e) => e.revision);
  return [...new Set(ordered)];
}

/** Loads the whole bank beside the playing rig, which keeps its own place. */
export function wholeBank(
  bank: readonly BankEntry[],
  playing: string,
  options: { available?: (id: string) => boolean; extra?: boolean } = {},
) {
  const order = renderOrder(bank).filter(
    (id) => id === playing || (options.available?.(id) ?? true),
  );
  const inside = order.includes(playing);
  // The extra rig runs last. Keep it off the same worker as 1A.
  if (order.length === 32 && (options.extra || !inside)) {
    order.push(order.shift()!);
  }
  return {
    planned: order.filter((id) => id !== playing),
    position: inside ? order.indexOf(playing) : order.length,
  };
}

/** The group a restart keeps, or undefined when none was loaded before. */
export function savedGroup(
  bank: readonly BankEntry[],
  playing: string,
  config: RigAudioState['configured'],
) {
  if (!config?.prepared?.length) return undefined;
  const members = new Set(bank.map((e) => e.revision));
  const previous = configuredOrder(config);
  const saved = previous.filter((id) => members.has(id));
  if (!saved.length) return undefined;
  const completeWithExtra =
    members.has(playing) &&
    saved.includes(playing) &&
    saved.length === members.size &&
    previous.length === saved.length + 1;
  return (completeWithExtra ? previous : saved).filter((id) => id !== playing);
}

type Weight = Pick<
  RigPage['presets'][number],
  'revision' | 'native_instances' | 'lv2_instances'
>;

/** Startup planning only. Keep one reference per graph, including repeated songs.
 * The live worker alone owns readiness and graph memory limits.
 * @see docs/capacity.md#switching-between-prepared-rigs */
export function planBank(
  bank: readonly BankEntry[],
  playing: string,
  rigs: readonly Weight[],
  options: {
    /** The next songs, to load before the rest of the bank. */
    upcoming?: readonly string[];
    /** Load only what the Pi 5 estimate allows. */
    guide?: { frames: number; rate: number };
  },
) {
  const weights = new Map(rigs.map((r) => [r.revision, r]));
  const members = new Set(bank.map((e) => e.revision));
  const ordered = new Set([
    ...bank.filter((e) => e.pinned).map((e) => e.revision),
    ...(options.upcoming ?? []).filter((id) => members.has(id)),
    ...members,
  ]);
  ordered.delete(playing);
  const plan: string[] = [];
  const skipped = new Map<string, string>();
  const guide = options.guide;
  // Pi 5 rehearsal figures, including the playing rig. Treat even an empty
  // graph as one unit, and account for the upper measured effect cost.
  const limit =
    guide?.rate === 48000
      ? ({ 64: 3, 96: 3, 128: 6, 256: 7 } as Record<number, number>)[
          guide.frames
        ]
      : undefined;
  function cost(id: string) {
    const rig = weights.get(id);
    if (!rig || !guide) return Infinity;
    const nativeCost = 48 + 0.44 * guide.frames;
    return Math.max(
      1,
      rig.native_instances + (rig.lv2_instances * 70) / nativeCost,
    );
  }
  let remaining = (limit ?? 0) - cost(playing);
  for (const id of ordered) {
    if (!weights.has(id)) {
      skipped.set(id, 'Unavailable in Library');
      continue;
    }
    if (guide && !limit) {
      skipped.set(id, 'No Pi reference for this buffer');
      continue;
    }
    if (guide && !(cost(id) <= remaining)) {
      skipped.set(id, 'Above Pi rehearsal estimate');
      continue;
    }
    plan.push(id);
    if (guide) remaining -= cost(id);
  }
  let estimateBlock: 'unsupported' | 'unknown' | 'capacity' | undefined;
  if (guide && !plan.length && [...ordered].some((id) => weights.has(id))) {
    if (!limit) estimateBlock = 'unsupported';
    else if (!weights.has(playing)) estimateBlock = 'unknown';
    else estimateBlock = 'capacity';
  }
  return { plan, skipped, estimateBlock };
}

/** An explicit occurrence distinguishes repeated songs using the same rig. */
export function nextRigs(order: SetOrder, currentId: string | undefined) {
  const index = currentId
    ? order.entries.findIndex((r) => r.entry.id === currentId)
    : -1;
  if (currentId && index === -1)
    throw new Error('The set list changed. Select a song again.');
  return order.entries
    .slice(index + 1)
    .filter((row) => row.entry.preset.kind === 'rig')
    .map((row) => row.content);
}
