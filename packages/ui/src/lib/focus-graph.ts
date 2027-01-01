// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ChainGraph, ROW } from './chain-graph';

type Point = { x: number; y: number };
export type Offsets = Record<string, Point>;

/** Pure view coordinates. Moving either end stretches the drawing without
 * changing the route. The input graph already has its columns assigned. */
export function focusGraph(
  source: ChainGraph,
  offsets: Offsets,
  drag?: Offsets,
) {
  const columns = Math.max(
    1,
    source.nodes.find((n) => n.id === 'out')?.col ?? 1,
  );
  const extent = (id: string) => drag?.[id]?.x ?? offsets[id]?.x ?? 0;
  const left = extent('in'),
    right = extent('out');
  const shift = (col: number) => left + ((right - left) * col) / columns;
  // A native insertion slot belongs to its adjacent block. Keep it attached
  // during drag as well as after release, without moving the next path.
  const anchors = new Map<string, string>();
  const kinds = new Map(source.nodes.map((n) => [n.id, n.kind]));
  for (const [from, to] of source.edges) {
    if (kinds.get(to) === 'slot' && kinds.get(from) === 'block')
      anchors.set(to, from);
    if (
      kinds.get(from) === 'slot' &&
      kinds.get(to) === 'block' &&
      !anchors.has(from)
    )
      anchors.set(from, to);
  }
  // Leave space above each path for its label and the reorder grip.
  const card = source.cardSize;
  const pitch = Math.max(
    ROW * 1.43,
    (card?.height ?? 0) + Math.max(60, card?.below ?? 0),
  );
  // A path with a long name pushes the paths under it down, and only those.
  const longer = new Map<number, number>();
  for (const n of source.nodes) {
    const more = (n.below ?? 0) - (card?.below ?? 0);
    if (n.lane !== undefined && more > 0)
      longer.set(n.row, Math.max(longer.get(n.row) ?? 0, more));
  }
  const pushed = (row: number) =>
    [...longer].reduce(
      (sum, [at, more]) => sum + more * Math.min(1, Math.max(0, row - at)),
      0,
    );
  const nodes = source.nodes.map((n) => {
    const anchor = anchors.get(n.id) ?? n.id;
    const offset = drag?.[anchor] ?? offsets[anchor];
    const end = n.id === 'in' || n.id === 'out';
    return {
      ...n,
      row: (n.row * pitch + pushed(n.row)) / ROW,
      offset: {
        x: shift(n.col) + (end ? 0 : (offset?.x ?? 0)),
        y: offset?.y ?? 0,
      },
    };
  });
  function relative(id: string, offset: Point) {
    if (id === 'in')
      return { x: Math.min(offset.x, right + columns * 12), y: 0 };
    if (id === 'out')
      return { x: Math.max(offset.x, left - columns * 12), y: 0 };
    const col = source.nodes.find((n) => n.id === id)?.col ?? 0;
    return { x: offset.x - shift(col), y: offset.y };
  }
  const below = Math.max(
    card?.below ?? 0,
    ...source.nodes.map((n) => n.below ?? 0),
  );
  return {
    graph: {
      ...source,
      nodes,
      cardSize: card && below ? { ...card, below } : card,
    },
    relative,
  };
}
