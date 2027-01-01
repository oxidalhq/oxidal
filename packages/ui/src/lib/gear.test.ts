// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { edgeShape, layoutGraph } from './chain-graph';
import { focusGraph } from './focus-graph';
import { blockGear, gearCard, gearHalf } from './gear';

it('draws every kind of TONE3000 gear as what it is, and a plug-in as a pedal', () => {
  const kind = (glyph?: Parameters<typeof blockGear>[0]['glyph']) =>
    blockGear({ brand: 'tone3000', glyph }).kind;
  expect(
    (['amp', 'rig', 'combo', 'cab', 'ir', 'pedal'] as const).map(kind),
  ).toEqual(['amp', 'rig', 'rig', 'cab', 'cab', 'pedal']);
  expect((['rack', 'space'] as const).map(kind)).toEqual(['rack', 'room']);
  expect(blockGear({ glyph: 'plugin' }).kind).toBe('amp');
  expect(blockGear({ glyph: 'plugin', category: 'Experimental' }).kind).toBe(
    'experiment',
  );
  expect(kind()).toBe('amp');
  expect(blockGear({ brand: 'lv2', glyph: 'reverb' }).kind).toBe('pedal');
  expect(blockGear({ brand: 'oxidal', effect: 'wah' }).kind).toBe('treadle');
});

it('plugs links into the gear itself and leaves room for the names', () => {
  const card = gearCard();
  const block = (id: string, row: number, half?: number) => ({
    id,
    kind: 'block' as const,
    name: id,
    col: id === 'b' ? 2 : 1,
    row,
    half,
  });
  const half = gearHalf('pedal', card.scale);
  const { graph } = focusGraph(
    {
      nodes: [block('a', 0, half), block('b', 0), block('c', 1)],
      edges: [['a', 'b']],
      cardSize: card,
    },
    {},
  );
  const lay = layoutGraph(graph);
  const [a, b, c] = graph.nodes;
  const link = edgeShape(a!, b!, lay);
  expect(link.x1).toBe(lay.xs[1]! + half);
  expect(link.x2).toBe(lay.xs[2]! - card.width / 2 - 2);
  expect((c!.row - a!.row) * 120).toBeGreaterThanOrEqual(
    card.height + card.below,
  );
});
