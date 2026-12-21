// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type IdStep, type RigBlockVM, routeAfter } from '../../rigChain';

// A stereo lane or a gap between two captures is a distinct destination.
// Only collapse trailing slots that share a real routing connection.
export function focusSlotAtEnd(
  route: IdStep[],
  id: string,
  tiles: RigBlockVM[],
) {
  let count = tiles.length;
  while (count && tiles[count - 1]!.empty) count--;
  if (!count || count === tiles.length || tiles.some((t) => t.stereoLane))
    return;
  const at = routeAfter(route, id);
  return at
    ? { at, count, tile: tiles[count]!.id, after: tiles[count - 1]!.label }
    : undefined;
}
