// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { describe, expect, it } from 'vitest';

import { type ChainGraph, nodeY } from './chain-graph';
import { focusGraph } from './focus-graph';

const source: ChainGraph = {
  nodes: [
    { id: 'in', name: 'Input', kind: 'cap', col: 0, row: 0 },
    { id: 'a', name: 'Echo', kind: 'block', col: 1, row: 0 },
    { id: 'b', name: 'Echo', kind: 'block', col: 1, row: 1 },
    { id: 'out', name: 'Output', kind: 'cap', col: 2, row: 0 },
  ],
  edges: [
    ['in', 'a'],
    ['in', 'b'],
    ['a', 'out'],
    ['b', 'out'],
  ],
};

describe('Focus map placement', () => {
  it.each([114, 136])(
    'leaves room for the next label below a %i px card',
    (height) => {
      const { graph } = focusGraph(
        { ...source, cardSize: { width: 224, height } },
        {},
      );
      const gap = nodeY(graph.nodes[2]!) - nodeY(graph.nodes[1]!) - height;
      expect(gap).toBeGreaterThanOrEqual(60);
    },
  );

  it('stretches both paths while keeping a manual move on just one instance', () => {
    const before = structuredClone(source);
    const view = focusGraph(source, { out: { x: 160, y: 0 } });
    const move = view.relative('b', { x: 100, y: 30 });
    expect(move).toEqual({ x: 20, y: 30 });
    const moved = focusGraph(source, { out: { x: 160, y: 0 }, b: move });
    expect(moved.graph.nodes[1]?.offset).toEqual({ x: 80, y: 0 });
    expect(moved.graph.nodes[2]?.offset).toEqual({ x: 100, y: 30 });
    expect(moved.graph.edges).toEqual(before.edges);
    expect(source).toEqual(before);
  });

  it('keeps endpoints level and discards a cancelled preview', () => {
    const view = focusGraph(source, {});
    const drag = { in: view.relative('in', { x: -100, y: 80 }) };
    const preview = focusGraph(source, {}, drag);
    expect(preview.graph.nodes[0]?.offset).toEqual({ x: -100, y: 0 });
    expect(preview.graph.nodes[2]?.offset).toEqual({ x: -50, y: 0 });
    expect(focusGraph(source, {}).graph).toEqual(view.graph);
  });
});

it('keeps an empty native slot aligned with its block during drag and on release', () => {
  const graph: ChainGraph = {
    nodes: [
      ...source.nodes,
      { id: 'end', kind: 'slot', name: 'Add', col: 2, row: 1 },
    ],
    edges: [
      ['in', 'b'],
      ['b', 'end'],
      ['end', 'out'],
    ],
  };
  const offset = { b: { x: -37, y: 83 } };
  for (const view of [
    focusGraph(graph, {}, offset),
    focusGraph(graph, offset),
  ]) {
    expect(view.graph.nodes.find((n) => n.id === 'end')?.offset).toEqual(
      offset.b,
    );
    expect(view.graph.nodes.find((n) => n.id === 'a')?.offset).toEqual({
      x: 0,
      y: 0,
    });
  }
});
