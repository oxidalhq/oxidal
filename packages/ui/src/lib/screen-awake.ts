// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { createContext } from 'react';

export const wakeChoices = [
  ['auto', 'Auto', 'Keep the screen awake in Gig Mode only.'],
  ['always', 'Always on', 'Keep the screen awake while Oxidal is visible.'],
  [
    'system',
    'System default',
    'Use the device’s screen timeout in every view.',
  ],
] as const;

export type WakeMode = (typeof wakeChoices)[number][0];
export const wakeMessages = {
  off: 'Screen awake: off',
  requesting: 'Screen awake: requesting',
  active: 'Screen awake: active',
  paused: 'Screen awake: paused by browser',
  denied: 'Screen awake: not allowed by browser or power settings',
  unavailable: 'Keep-awake unavailable. Use HTTPS and a supported browser.',
};
export type WakeStatus = keyof typeof wakeMessages;
export type ScreenAwake = {
  mode: WakeMode;
  status: WakeStatus;
  change: (mode: WakeMode) => void;
  retry: () => void;
  setGig?: (active: boolean) => void;
};
export const ScreenAwakeContext = createContext<ScreenAwake | null>(null);
