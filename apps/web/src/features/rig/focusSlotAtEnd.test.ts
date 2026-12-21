// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { RigBlockVM } from '../../rigChain';
import { focusSlotAtEnd } from './focusSlotAtEnd';
import { routeGraph } from './routeGraph';
const amp: RigBlockVM = {
  id: 'a',
  kind: 'amp',
  label: 'Combo',
  on: true,
  face: null,
};
const empty = { ...amp, id: 'first', empty: true };
it('uses the correct trailing slot and routing position even on the fourth branch', () => {
  const route = [
    {
      split: 's',
      merge: 'm',
      branches: [['a'], ['b'], ['c'], ['tone']],
      gains: [1, 1, 1, 1],
    },
  ];
  const end = focusSlotAtEnd(route, 'tone', [
    amp,
    empty,
    { ...empty, id: 'second' },
  ]);
  expect(end).toEqual({
    count: 1,
    tile: 'first',
    after: 'Combo',
    at: { split: 's', path: 3, index: 1 },
  });
});
it('retains distinct inner gaps and leaves stereo, empty and non-routable slots alone', () => {
  expect(focusSlotAtEnd(['x'], 'x', [empty, amp])).toBeUndefined();
  expect(focusSlotAtEnd(['x'], 'x', [empty])).toBeUndefined();
  expect(
    focusSlotAtEnd(['x'], 'x', [{ ...amp, stereoLane: 'left' }, empty]),
  ).toBeUndefined();
  expect(focusSlotAtEnd(['y'], 'x', [amp, empty])).toBeUndefined();
  const g = routeGraph(['x'], () => [amp, { ...amp, id: 'cab' }], {
    sharedEnds: new Map([['x', true]]),
  });
  expect([...g.inner.values()]).toEqual(['cab']);
  expect(g.graph.nodes.some((n) => n.kind === 'slot')).toBe(false);
});
