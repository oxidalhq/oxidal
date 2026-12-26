// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { createContext } from 'react';

/**
 * Full screen for the whole page. `toggle` is missing where the browser cannot
 * do it; null when there is nothing to offer, as from a Home Screen icon.
 */
export const FullscreenContext = createContext<{
  on: boolean;
  toggle?: () => void;
} | null>(null);
