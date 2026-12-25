// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ComponentProps, createContext, type ReactNode } from 'react';

import type { KnobBody } from './knob-editor.demo';

/** When a story provides it, the block panel shows knobs instead of sliders. */
export const KnobView = createContext<
  ((props: ComponentProps<typeof KnobBody>) => ReactNode) | null
>(null);
