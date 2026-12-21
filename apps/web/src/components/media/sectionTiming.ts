// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { CuedTrack, SectionCue } from '../../generated/contract';

/** Markers last until the next start. A range ends just before B. @see docs/media.md */
export function sectionTiming(
  cues: SectionCue[],
  track: CuedTrack,
  at: number,
  source?: string | null,
) {
  const matches = cues.filter(
    (c) => c.asset === track.id || c.asset === source,
  );
  const available = matches
    .filter((c) => c.rate === track.rate && c.frames === track.frames)
    .sort((x, y) => x.a - y.a);
  const last = available.filter((c) => c.a <= at).at(-1);
  const matchesAt = available.filter(
    (c) => c.a <= at && (c.b == null ? c.a === last?.a : at < c.b),
  );
  const current = matchesAt.length === 1 ? matchesAt[0] : undefined;
  return {
    available,
    current,
    overlap: matchesAt.length > 1,
    next: available.find((c) => c.a > at),
    unavailable: matches.length - available.length,
  };
}
