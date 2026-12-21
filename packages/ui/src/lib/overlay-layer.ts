// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { createContext, useContext } from 'react';

/** Portals keep React context even when their elements move outside the dialog.
 * @see apps/storybook/docs/guide.md
 */
export const DialogLayer = createContext(false);

/** A popup must remain above its owning modal and below the notice tray. */
export function useFloatingLayer() {
  return useContext(DialogLayer)
    ? 'z-[calc(var(--z-index-dialog)+1)]'
    : 'z-popover';
}
