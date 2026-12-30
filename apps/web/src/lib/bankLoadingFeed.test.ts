// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import type { BankLoading, RigAudioState } from '../api';
import {
  bankProgress,
  publishBankLoading,
  useBankProgress,
} from './bankLoadingFeed';

const loading: BankLoading = {
  state: 'preparing',
  ready: 1,
  total: 2,
  current: 'b',
  presets: [
    { revision: 'a', name: 'Glass', state: 'ready' },
    { revision: 'b', state: 'preparing' },
  ],
  elapsed_ms: 1200,
};
const running = { phase: 'running', configured: { revision: 'a' } } as Pick<
  RigAudioState,
  'phase' | 'configured'
>;
afterEach(() => act(() => publishBankLoading(null)));

it('names every preset, also one without a saved name', () => {
  const shown = bankProgress(loading, { ...running, phase: 'starting' });
  expect(shown.presets.map((p) => p.name)).toEqual(['Glass', 'Preset 2']);
  expect(shown.playing).toBeUndefined();
  expect(bankProgress(loading, running).playing).toBe('a');
});

it.each([
  [{ preset: 'a', name: 'Glass' }, 'Could not load Glass. Capture is missing.'],
  [{ preset: 'b' }, 'Could not load one of the presets. Capture is missing.'],
  [{}, 'Could not load the bank. Capture is missing.'],
])('explains a failure: %#', (which, sentence) => {
  const failure = { reason: 'capture is missing', ...which };
  expect(bankProgress({ ...loading, state: 'failed', failure }).failure).toBe(
    sentence,
  );
});

it('stays quiet until a device reports it, and refuses an unknown record', () => {
  const { result } = renderHook(() => useBankProgress());
  expect(result.current).toBeUndefined();
  act(() => publishBankLoading(loading));
  expect(result.current).toMatchObject({ state: 'preparing', ready: 1 });
  expect(() => publishBankLoading({ state: 'new' })).toThrow('Incompatible');
  act(() => publishBankLoading({ ...loading, state: 'idle' }));
  expect(result.current).toBeUndefined();
});
