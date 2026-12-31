// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ResourceReadings } from '@oxidal/design-system/widgets/resource-strip';

/** How long the health light keeps showing trouble after it stops. */
const HOLD_SECONDS = 60;

type Reading = {
  /** Frames played since audio started: the device's own clock. */
  frames: number;
  sampleRate: number;
  /** Slowest recent block, as a fraction of the time it had. */
  peak: number;
  late: number;
  xruns: number;
  clips: number;
};

type Trouble = Reading & {
  worst: number;
  slowAt?: number;
  xrunAt?: number;
  clipAt?: number;
  recent: NonNullable<ResourceReadings['recent']>;
};

/**
 * What went wrong in the last minute. The device counts since audio started,
 * so one slow block at noon would otherwise keep the light on all evening.
 * Counts found when the screen opens are history, not new trouble.
 */
export function recentTrouble(
  before: Trouble | null,
  now: Reading | null,
): Trouble | null {
  if (!now) return before;
  // Audio started again: its counts begin at zero, so all of them are new.
  const restarted = !!before && now.frames < before.frames;
  const last = restarted ? { late: 0, xruns: 0, clips: 0 } : (before ?? now);
  const held = restarted ? null : before;
  const late = now.late > last.late;
  const hold = HOLD_SECONDS * now.sampleRate;
  const within = (at?: number) => at !== undefined && now.frames - at < hold;
  const slow = late || now.peak > 0.9;
  const slowAt = slow ? now.frames : held?.slowAt;
  const worst = Math.max(
    now.peak,
    late ? 1 : 0,
    within(held?.slowAt) ? held!.worst : 0,
  );
  const xrunAt = now.xruns > last.xruns ? now.frames : held?.xrunAt;
  const clipAt = now.clips > last.clips ? now.frames : held?.clipAt;
  return {
    ...now,
    worst,
    slowAt,
    xrunAt,
    clipAt,
    recent: {
      peak: within(slowAt) ? worst : now.peak,
      xruns: within(xrunAt) ? now.xruns : 0,
      clips: within(clipAt) ? now.clips : 0,
    },
  };
}
