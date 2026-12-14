import type { ChainGraph } from './chain-graph';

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
  const nodes = source.nodes.map((n) => {
    const offset = drag?.[n.id] ?? offsets[n.id];
    const end = n.id === 'in' || n.id === 'out';
    return {
      ...n,
      row: n.row * 1.43,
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
  return { graph: { ...source, nodes }, relative };
}
