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
  return {
    insetTop: phone ? 158 : 128,
    frame: {
      right: docked && tab ? 388 : 0,
      editorBottom,
      bottom: tab ? editorBottom : 68,
    },
  };
}
