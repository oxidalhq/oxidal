// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** Keep canvas geometry, labels and drawn card dimensions in step. @see docs/interface.md */
export const focusDesktopCard = { width: 224, height: 136 };
export const focusMeterInset = 126;
export function focusDensity(zoom: number) {
  return { 'data-overview': zoom < 0.68, 'data-small': zoom < 0.39 };
}
