// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** Space that open docks cover at each side of the canvas. */
/** Below this zoom a block's name is too small to read. */
export const READABLE = 0.55;

export type DockSides = { left: number; right: number };

/**
 * Which dock space Fit rig keeps clear. Docks are kept clear while the rig
 * can still be read beside them, or fits at least half as large as it would
 * across the whole canvas;
 * when they leave only a narrow gap, the rig fits the whole canvas and the
 * docks overlap it.
 */
export function fitClearOf(
  width: number,
  beside: DockSides,
  scaleIn: (width: number) => number,
): DockSides {
  const clear = scaleIn(width - beside.left - beside.right);
  return clear >= Math.min(READABLE, scaleIn(width) / 2)
    ? beside
    : { left: 0, right: 0 };
}
