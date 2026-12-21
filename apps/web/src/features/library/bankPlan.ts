// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { RigPage, SetOrder } from '../../api';
import type { BankEntry } from '../../presetChoices';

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
    upcoming?: readonly string[];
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
    if (!guide && plan.length >= 4) {
      skipped.set(id, 'Outside the default startup group');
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
