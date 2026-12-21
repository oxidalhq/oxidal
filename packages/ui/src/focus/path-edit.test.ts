// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { describe, expect, it } from 'vitest';

import { glyphForBlock } from '../lib/block-glyphs';
import {
  dropEdge,
  edgeMid,
  edgeShape,
  graphBounds,
  layoutGraph,
  nodeX,
  nodeY,
} from '../lib/chain-graph';
import { blocksOf, isSplit, locate, moveStep, type Split } from '../lib/route';
import { routeGraph } from '../lib/route-graph';
import { amp, cab, delay } from '../patterns/rig.fixtures';
import type { BlockModel } from '../widgets/block-editor';
import { editPath, moveTarget } from './path-edit';
import { initialPreset, type Sound } from './session-model';

function fixture() {
  const owner: Split<BlockModel> = {
    split: true,
    id: 'fork',
    levels: [-6, 0],
    names: ['Crunch', 'Clean'],
    branches: [
      [
        amp('amp', 'Tweed', 'plexi'),
        {
          split: true,
          id: 'cabs',
          branches: [[cab('cab', 'Tweed', 'gb412')], []],
        },
      ],
      [delay('echo')],
    ],
  };
  const sound: Sound = {
    ...initialPreset('studio').initial,
    route: [owner],
    scenes: [
      {
        id: 'a',
        name: 'A',
        on: { amp: false },
        values: { cab: { level: 2 } },
        levels: { fork: [-3, 1], cabs: [0, -9] },
      },
    ],
  };
  return { owner, sound };
}
describe('Focus path edits', () => {
  it('steps into and out of a split from both sides, leaving a dry path behind', () => {
    const { owner } = fixture();
    const route = [delay('before'), owner, delay('after')];
    expect(moveTarget(route, 'before', 'left')).toBeNull();
    expect(moveTarget(route, 'after', 'right')).toBeNull();
    expect(moveTarget(route, 'before', 'right')).toEqual({
      path: [1, 0],
      index: 0,
    });
    expect(moveTarget(route, 'after', 'left')).toEqual({
      path: [1, 0],
      index: 2,
    });
    expect(moveTarget(route, 'echo', 'left')).toEqual({ path: [], index: 1 });
    expect(moveTarget(route, 'echo', 'right')).toEqual({ path: [], index: 2 });
    expect(moveTarget(route, 'amp', 'right')).toEqual({
      path: [1, 0, 1, 0],
      index: 0,
    });
    expect(moveTarget(route, 'cab', 'right')).toEqual({
      path: [1, 0],
      index: 2,
    });
    const to = moveTarget(route, 'echo', 'up')!;
    const next = moveStep(route, 'echo', to.path, to.index);
    expect(locate(next, 'echo')).toEqual({ path: [1, 0], index: 0 });
    expect(next[1]).toMatchObject({ branches: [expect.any(Array), []] });
    const insert = moveTarget(route, 'before', 'right')!;
    const inside = moveStep(route, 'before', insert.path, insert.index);
    expect(locate(inside, 'before')).toEqual({ path: [0, 0], index: 0 });
    const out = moveTarget(inside, 'before', 'left')!;
    expect(moveStep(inside, 'before', out.path, out.index)).toEqual(route);
  });
  it('fits moved cards on either side of the initial drawing and swaps neighbours', () => {
    const { graph } = routeGraph(
      initialPreset('quiet').initial.route,
      glyphForBlock,
      true,
    );
    const lay = layoutGraph(graph);
    const [a, b] = graph.nodes.filter((n) => n.kind === 'block');
    if (!a || !b) throw new Error('Expected amp and cab');
    const at = (n: typeof a, dx: number) => ({
      x: nodeX(n, lay) + dx,
      y: nodeY(n),
    });
    expect(dropEdge(graph, lay, at(b, -20), a.id, 0.5)).toEqual([b.id, 'out']);
    expect(dropEdge(graph, lay, at(a, 20), b.id, 0.5)).toEqual(['in', a.id]);
    expect(graphBounds(graph.nodes, lay)).toEqual({
      x: 0,
      y: 0,
      w: lay.w,
      h: lay.h,
    });
    a.offset = { x: -lay.w, y: -400 };
    b.offset = { x: lay.w, y: 500 };
    const frame = graphBounds(graph.nodes, lay);
    expect(frame.x).toBeLessThan(nodeX(a, lay));
    expect(frame.y).toBeLessThan(nodeY(a));
    expect(frame.x + frame.w).toBeGreaterThan(nodeX(b, lay));
    expect(frame.y + frame.h).toBeGreaterThan(nodeY(b));
  });
  it('uses the wider card edges for arrows and the full card for drops', () => {
    const { graph } = routeGraph(
      initialPreset('quiet').initial.route,
      glyphForBlock,
      true,
    );
    const wide = { ...graph, cardSize: { width: 224, height: 136 } };
    const lay = layoutGraph(wide);
    const [a, b] = graph.nodes.filter((n) => n.kind === 'block');
    if (!a || !b) throw new Error('Expected amp and cab');
    const edge = edgeShape(a, b, lay);
    expect(edge.x1).toBe(nodeX(a, lay) + 112);
    expect(edge.x2).toBe(nodeX(b, lay) - 114);
    expect(
      dropEdge(
        wide,
        lay,
        { x: nodeX(b, lay) + 104, y: nodeY(b) + 62 },
        a.id,
        0.72,
      ),
    ).toEqual([b.id, 'out']);
    expect(layoutGraph(graph).cardWidth).toBe(168);
  });
  it('centres every insertion on a level cable and bends only between rows', () => {
    const { graph } = routeGraph(
      initialPreset('quiet').initial.route,
      glyphForBlock,
      true,
    );
    const lay = layoutGraph(graph);
    const node = (id: string) => ({
      ...graph.nodes.find((n) => n.id === id)!,
      offset: { x: 0, y: 0 },
    });
    expect(graph.edges).toHaveLength(3);
    for (const [from, to] of graph.edges) {
      const start = node(from);
      const end = node(to);
      const edge = edgeShape(start, end, lay);
      expect(edge.y).toBe(nodeY(start));
      expect(edge.y).toBe(nodeY(end));
      expect(edge.d).toBe(`M ${edge.x1} ${edge.y} H ${edge.x2}`);
      end.offset.y = 80;
      expect(edgeShape(start, end, lay).d).toContain(' C ');
    }
  });
  it('places an independent copy beside the source, including nested scene overrides', () => {
    const { sound, owner } = fixture();
    const next = editPath(sound, owner, 0, 'copy');
    const fork = next.route[0]!;
    if (!isSplit(fork)) throw new Error('Lost split');
    expect(fork.levels).toEqual([-6, -6, 0]);
    const [a, b] = blocksOf(fork.branches[1]!);
    const inner = fork.branches[1]![1]!;
    expect(inner.id).not.toBe('cabs');
    expect(a!.id).not.toBe('amp');
    expect(b!.id).not.toBe('cab');
    expect(next.scenes[0]!.levels.fork).toEqual([-3, -3, 1]);
    expect(next.scenes[0]!.levels[inner.id]).toEqual([0, -9]);
    expect(next.scenes[0]!.on[a!.id]).toBe(false);
    expect(next.scenes[0]!.values![b!.id]).toEqual({ level: 2 });
    expect(editPath(next, fork, 1, 'remove')).toEqual(sound);
    expect(owner.branches).toHaveLength(2);
  });
  it('removes nested scene settings and flattens the surviving branch', () => {
    const { sound, owner } = fixture();
    const next = editPath(sound, owner, 0, 'remove');
    expect(next.route).toEqual(owner.branches[1]);
    expect(next.scenes[0]).toMatchObject({ on: {}, values: {}, levels: {} });
  });
  it('keeps insertion targets distinct for consecutive dry paths and a nested split', () => {
    const { owner } = fixture();
    const { graph, at } = routeGraph(
      [{ ...owner, branches: [...owner.branches, [], []] }],
      glyphForBlock,
      true,
    );
    expect(at.get('fork:split>fork:dry:2')).toEqual({ path: [0, 2], index: 0 });
    expect(at.get('fork:split>fork:dry:3')).toEqual({ path: [0, 3], index: 0 });
    expect(at.get('cabs:split>cabs:dry:1')).toEqual({
      path: [0, 0, 1, 1],
      index: 0,
    });
    const lay = layoutGraph({ ...graph, gap: 100 });
    const targets = graph.edges
      .filter(([from]) => !from.includes(':dry:'))
      .map(([a, b]) => {
        const node = (id: string) => ({
          ...graph.nodes.find((n) => n.id === id)!,
          offset: { x: 0, y: 0 },
        });
        const { x, y } = edgeMid(node(a), node(b), lay);
        return [x, y].join(',');
      });
    expect(new Set(targets).size).toBe(targets.length);
  });
});
