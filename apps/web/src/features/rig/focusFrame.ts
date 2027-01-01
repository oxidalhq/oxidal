// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { focusDesktopCard } from '@oxidal/design-system/lib/focus-layout';

import type { FocusMap } from './useFocusView';

export function focusCardWidth(focus: FocusMap) {
  return focus.phone ? 180 : focusDesktopCard.width;
}

// Fit around the floating controls. Panning still uses the full canvas.
export function focusFrame(focus?: FocusMap) {
  if (!focus) return {};
  const { phone, position, tab } = focus;
  const docked = !phone && position === 'right';
  const editorBottom =
    docked || typeof position === 'object'
      ? 68
      : phone
        ? window.innerHeight * 0.5 + 36
        : window.innerHeight * 0.48 + 44;
  // The bar above the rig while a block's panel is open.
  const editorTop = phone ? 158 : 128;
  return {
    // With no panel open there is room to keep clear of the line under the
    // readings too, such as "MIDI not connected". It comes and goes, and the
    // chain must not move with it. An upright phone's now playing card has one
    // more line than the scene bar.
    insetTop:
      phone && !tab && window.innerHeight > 600
        ? window.innerWidth <= 480
          ? 254
          : 206
        : editorTop,
    frame: {
      right: docked && tab ? 388 : 0,
      editorBottom,
      editorTop,
      // On a wide screen the scene bar floats above the bottom controls.
      bottom: tab ? editorBottom : phone ? 68 : 120,
    },
  };
}
