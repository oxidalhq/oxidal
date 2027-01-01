// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { fitClearOf, READABLE } from './fit-docks';

// A 700 px wide rig, as large as it fits up to 1.5×, never below 2%.
const scaleIn = (width: number) =>
  Math.min(1.5, Math.max(0.02, (width - 88) / 700));

it('fits between docks that leave room for a readable rig', () => {
  const docks = { left: 300, right: 300 };
  expect(fitClearOf(1500, docks, scaleIn)).toBe(docks);
});

it('fits the whole canvas when docks leave a narrow gap', () => {
  // A 892 px window with the Sheet and Venue EQ docks open.
  expect(fitClearOf(892, { left: 380, right: 510 }, scaleIn)).toEqual({
    left: 0,
    right: 0,
  });
});

it('keeps docks clear of a short rig that can still be read', () => {
  // A 1191 px window, where a short rig would fill the whole canvas at 1.34×.
  const docks = { left: 315, right: 315 };
  const short = (width: number) => Math.min(1.34, (width - 200) / 560);
  expect(short(561)).toBeGreaterThan(READABLE);
  expect(fitClearOf(1191, docks, short)).toBe(docks);
});
