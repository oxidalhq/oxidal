// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { createContext, useContext } from 'react';

import type { DockParts } from '@oxidal/design-system/patterns/dock-zones';

/** The dock's bottom zone, for a screen that places it itself (the Rig, above its chain bar). */
export const DockPartsContext = createContext<DockParts | null>(null);

export const useDockParts = () => useContext(DockPartsContext);
