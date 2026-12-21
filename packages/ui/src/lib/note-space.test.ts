// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { noteScale, withNotes } from './note-space';

it('keeps notes readable when zoomed out, except in a very short window', () => {
  expect(noteScale(1, false)).toBe(1);
  expect(noteScale(0.3, false)).toBeCloseTo(2.5);
  expect(noteScale(0.3, true)).toBe(1);
});

it('widens the chain bounds to take in every note', () => {
  const chain = { x: 0, y: 0, w: 1000, h: 300 };
  expect(withNotes(chain, [], { x: 50, y: 150 }, 240)).toBe(chain);
  // A note far left and below the chain, measured from IN at (50, 150).
  expect(
    withNotes(
      chain,
      [{ x: -900, y: 400, w: 300, h: 120 }],
      { x: 50, y: 150 },
      240,
    ),
  ).toEqual({ x: -874, y: 0, w: 1874, h: 694 });
  // A note without a size uses the default width and height.
  expect(
    withNotes(chain, [{ x: 1000, y: -400 }], { x: 50, y: 150 }, 240),
  ).toEqual({ x: 0, y: -274, w: 1314, h: 574 });
});
