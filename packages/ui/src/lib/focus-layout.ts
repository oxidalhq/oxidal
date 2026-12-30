// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** Keep canvas geometry, labels and drawn card dimensions in step. @see docs/interface.md */
export const focusDesktopCard = { width: 224, height: 136 };
/**
 * The room Fit leaves on each side for the readings, which grow with the side
 * labels. The longest is about twelve characters. An eighth of the width at
 * most, so a small window keeps readable blocks.
 */
export const focusMeterInset = (labels = 100, width = Infinity) =>
  Math.round(Math.max(126, Math.min(width / 8, 39 + 1.15 * labels)));
export function focusDensity(zoom: number) {
  return { 'data-overview': zoom < 0.68, 'data-small': zoom < 0.39 };
}
