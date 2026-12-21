// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { BLOCK_ENABLED_SUFFIX, laneName } from './nativeLanes';
import { expandNativeLanes, nativeLaneOf } from './nativeRouteDrawing';

it('names every Oxidal lane code in plain words', () => {
  expect([0, 1, 2, 3, 4].map(laneName)).toEqual([
    'Left chain',
    'Right chain',
    'Before the split',
    'After the merge',
    'Unknown chain',
  ]);
  expect(
    'Drive · before the split · enabled'.replace(BLOCK_ENABLED_SUFFIX, ''),
  ).toBe('Drive');
});

it('leaves a route without stereo or routed TONE3000 blocks unchanged', () => {
  const route = ['a', 'b'];
  const { drawn, toRoute } = expandNativeLanes(route, new Map());
  expect(drawn).toBe(route);
  expect(toRoute({ split: null, path: 0, index: 1 })).toEqual({
    split: null,
    path: 0,
    index: 1,
  });
});

it('draws a stereo TONE3000 block as its two chains in one step', () => {
  const { drawn, toRoute } = expandNativeLanes(
    ['fuzz', 'amp', 'delay'],
    new Map([['amp', { head: false, right: true, tail: false }]]),
  );
  expect(drawn).toEqual([
    'fuzz',
    {
      split: 'amp~stereo',
      merge: 'amp~stereo',
      gains: [1, 1],
      branches: [['amp~L'], ['amp~R']],
    },
    'delay',
  ]);
  expect(toRoute({ split: null, path: 0, index: 2 })?.index).toBe(2);
});

it('draws shared blocks before the split and after the merge in signal order', () => {
  const { drawn, toRoute } = expandNativeLanes(
    ['fuzz', 'amp', 'delay'],
    new Map([['amp', { head: true, right: true, tail: true }]]),
  );
  expect(drawn.map((s) => (typeof s === 'string' ? s : s.split))).toEqual([
    'fuzz',
    'amp~H',
    'amp~stereo',
    'amp~T',
    'delay',
  ]);
  const top = (index: number) => ({ split: null, path: 0, index });
  // Before and after the TONE3000 block map to its route neighbours.
  expect(toRoute(top(1))).toEqual(top(1));
  expect(toRoute(top(4))).toEqual(top(2));
  expect(toRoute(top(5))).toEqual(top(3));
  // Inside the block there is no route position: nothing is added or dropped there.
  expect(toRoute(top(2))).toBeNull();
  expect(toRoute(top(3))).toBeNull();
});

it('draws a mono routed block as one line and maps positions inside branches', () => {
  const route = [
    {
      split: 's',
      merge: 'm',
      gains: [1, 1],
      branches: [['amp'], ['dry']],
    },
  ];
  const { drawn, toRoute } = expandNativeLanes(
    route,
    new Map([['amp', { head: true, right: false, tail: false }]]),
  );
  const first = drawn[0];
  expect(typeof first === 'object' ? first.branches[0] : null).toEqual([
    'amp~H',
    'amp~L',
  ]);
  expect(toRoute({ split: 's', path: 0, index: 1 })).toBeNull();
  expect(toRoute({ split: 's', path: 0, index: 2 })).toEqual({
    split: 's',
    path: 0,
    index: 1,
  });
  expect(toRoute({ split: 's', path: 1, index: 1 })?.index).toBe(1);
});

it('reads a drawn id back to its block and lane', () => {
  expect(nativeLaneOf('amp~T')).toEqual({ id: 'amp', lane: 'tail' });
  expect(nativeLaneOf('amp')).toEqual({ id: 'amp', lane: null });
});
