// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type {
  ProcessingChoice,
  ProcessingInstance,
} from '@oxidal/design-system/patterns/rig-performance';

/** Late audio must go on for this long, so one slow moment says nothing. */
const LASTS_SECONDS = 4;
/** And is over when none came for this long. */
const QUIET_SECONDS = 10;
/** The rig itself fills the time it has, rather than something else on the device. */
const FULL = 0.9;

type Reading = {
  revision: string;
  /** Frames played since audio started: the device's own clock. */
  frames: number;
  sampleRate: number;
  /** Blocks that missed their time since audio started. */
  late: number;
  /** The time that 95% of recent blocks needed, as a fraction of what they had. */
  p95: number;
};

export type HeavyWatch = {
  revision: string;
  frames: number;
  late: number;
  firstLate?: number;
  lastLate?: number;
  heavy: boolean;
};

/**
 * Whether the playing preset needs more than this device has. Counts found on
 * opening, after a restart or from another preset are not about this one.
 * @see docs/performance.md
 */
export function watchHeavyRig(
  before: HeavyWatch | null,
  now: Reading | null,
): HeavyWatch | null {
  if (!now) return null;
  const { revision, frames, late } = now;
  if (!before || before.revision !== revision || frames < before.frames)
    return { revision, frames, late, heavy: false };
  if (frames === before.frames) return before;
  if (late > before.late && now.p95 >= FULL) {
    const firstLate = before.firstLate ?? frames;
    const lasted = frames - firstLate >= LASTS_SECONDS * now.sampleRate;
    return {
      revision,
      frames,
      late,
      firstLate,
      lastLate: frames,
      heavy: before.heavy || lasted,
    };
  }
  const over =
    before.lastLate === undefined ||
    frames - before.lastLate >= QUIET_SECONDS * now.sampleRate;
  return over
    ? { revision, frames, late, heavy: false }
    : { ...before, frames, late };
}

/** The same rig with every capture in Lite, or null when nothing would change.
 * Other processing choices stay as they are. */
export function liteChoice(
  current: ProcessingChoice | undefined,
  instances: ProcessingInstance[],
): ProcessingChoice | null {
  if (!instances.some(({ blocks }) => blocks.some(({ size }) => size > 0)))
    return null;
  const kept = current?.enabled ? current : undefined;
  const rates = Object.entries(kept?.instances ?? {}).flatMap(
    ([id, { oversampling }]) =>
      oversampling == null ? [] : [[id, { oversampling }] as const],
  );
  return {
    ...kept,
    ...(current?.target_frames != null && {
      target_frames: current.target_frames,
    }),
    enabled: true,
    nam_size: 0,
    instances: rates.length ? Object.fromEntries(rates) : undefined,
  };
}
