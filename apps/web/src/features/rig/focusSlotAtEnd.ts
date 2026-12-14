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
