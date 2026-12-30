// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useMemo, useSyncExternalStore } from 'react';

import type { BankProgress } from '@oxidal/design-system/lib/bank-progress';

import { type BankLoading, parseBankLoading, type RigAudioState } from '../api';
import { friendlyError } from './friendlyError';

const listeners = new Set<() => void>();
let latest: BankLoading | null = null;

/**
 * How far the presets have loaded, sent as `bank` events on the tab's one
 * device event stream: at once when it opens, then at most four times a
 * second. A device without this event leaves it empty, and the screens show
 * what they did before.
 * @see docs/gapless-audio.md#loading-progress
 */
export function publishBankLoading(value: unknown) {
  latest = value === null ? null : parseBankLoading(value);
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const read = () => latest;
export const useBankLoading = () => useSyncExternalStore(subscribe, read, read);

/** The device's record in the words of the shared screens. */
export function bankProgress(
  loading: BankLoading,
  audio?: Pick<RigAudioState, 'phase' | 'configured'> | null,
): BankProgress {
  const { failure } = loading;
  return {
    state: loading.state,
    ready: loading.ready,
    total: loading.total,
    elapsedMs: loading.elapsed_ms,
    presets: loading.presets.map((preset, i) => ({
      id: preset.revision,
      name: preset.name ?? `Preset ${i + 1}`,
      state: preset.state,
    })),
    failure: failure
      ? friendlyError(
          failure.reason,
          failure.name
            ? `load ${failure.name}`
            : failure.preset
              ? 'load one of the presets'
              : 'load the bank',
        )
      : undefined,
    playing:
      audio?.phase === 'running' ? audio.configured?.revision : undefined,
  };
}

/** Nothing until the device reports it. */
export function useBankProgress(audio?: RigAudioState | null) {
  const loading = useBankLoading();
  const phase = audio?.phase;
  const configured = audio?.configured;
  return useMemo(
    () =>
      loading && loading.state !== 'idle'
        ? bankProgress(loading, phase && { phase, configured })
        : undefined,
    [loading, phase, configured],
  );
}
