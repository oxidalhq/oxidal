// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import type { ScreenAwake, WakeMode, WakeStatus } from '../lib/screen-awake';

// Preview browser decisions without requesting a real wake lock in Storybook.
export function useWakePreview(
  gig: boolean,
  initial: WakeStatus = 'active',
): ScreenAwake {
  const [mode, change] = useState<WakeMode>('auto');
  const [result, setResult] = useState(initial);
  const wanted = mode === 'always' || (mode === 'auto' && gig);
  return {
    mode,
    change,
    status: wanted ? result : 'off',
    retry: () => setResult('active'),
  };
}
