// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { alignPlan, heldText, matchPlan, type Sides } from './pathTools';

const heard = (
  lufs: number | null,
  later_ms = 0,
  inverted = false,
  alike = 0.9,
) => ({ lufs, later_ms, inverted, alike });
const EVEN: Sides[] = [
  [1, 1],
  [1, 1],
];

it('turns an upside-down path over and lets the early path wait', () => {
  const late = alignPlan([heard(-20), heard(-22, 0.1458, true)], EVEN);
  expect(late.change).toEqual({ delays: [0.1458, 0], flip: [false, true] });
  expect(late.note).toBe('Flipped path 2. The paths line up now.');
  const early = alignPlan([heard(-20), heard(-22, -0.1458)], EVEN);
  expect(early.change).toEqual({ delays: [0, 0.1458], flip: [false, false] });
  expect(early.note).toBe('The paths line up now.');
});

it('changes nothing a second time', () => {
  const again = alignPlan(
    [heard(-20), heard(-22, 0.1458, true)],
    [
      [1, 1],
      [-0.7, -0.7],
    ],
    [0.1458, 0],
  );
  expect(again).toEqual({ change: null, note: 'These paths already line up.' });
});

it('removes a delay that is no longer needed', () => {
  const plan = alignPlan([heard(-20), heard(-20)], EVEN, [0.5, 0]);
  expect(plan.change?.delays).toEqual([0, 0]);
  expect(plan.note).toBe('The paths line up now.');
});

it('leaves paths alone that share too little', () => {
  const two = alignPlan([heard(-20), heard(-20, 1.2, true, 0.3)], EVEN);
  expect(two.change).toBeNull();
  expect(two.note).toBe(
    'Path 2 sounds too different from path 1 to line up. Nothing changed.',
  );
  const three = alignPlan(
    [heard(-20), heard(-20, 1.2, true, 0.3), heard(-20, 0.25)],
    [...EVEN, [1, 1]],
    [0, 0.4, 0],
  );
  expect(three.change).toEqual({
    delays: [0.25, 0.4, 0],
    flip: [false, false, false],
  });
});

it('asks for a scene that plays both paths', () => {
  const note = 'Only one path plays here. Choose a scene that plays both.';
  const off: Sides[] = [
    [1, 1],
    [0, 0],
  ];
  expect(alignPlan([heard(-20), heard(null)], EVEN).note).toBe(note);
  expect(alignPlan([heard(-20), heard(-20)], off).note).toBe(note);
  expect(matchPlan([heard(-20), heard(-20)], off).note).toBe(note);
});

it('brings the louder path down and keeps its pan and polarity', () => {
  const plan = matchPlan(
    [heard(-18), heard(-24)],
    [
      [-1, -0.5],
      [1, 1],
    ],
  );
  const by = 10 ** (-6 / 20);
  expect(plan.change?.[0]?.[0]).toBeCloseTo(-by, 6);
  expect(plan.change?.[0]?.[1]).toBeCloseTo(-by / 2, 6);
  expect(plan.change?.[1]).toBeNull();
  expect(plan.note).toBe(
    'Turned path 1 down 6.0 dB. The paths are equally loud.',
  );
  expect(matchPlan([heard(-18), heard(-18.3)], EVEN).change).toBeNull();
});

it('says which paths wait', () => {
  expect(heldText([0.15, 0, 0.3])).toBe(
    'Path 1 waits 0.15 ms and path 3 waits 0.30 ms',
  );
  expect(heldText([0, 0])).toBe('');
});
