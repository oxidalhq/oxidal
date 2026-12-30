// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CircleHalf, type Icon, Warning } from '@phosphor-icons/react';

export type BankRowState = 'waiting' | 'preparing' | 'ready' | 'failed';
/** How far the presets of the playing rig have loaded, as the device reports it. */
export type BankProgress = {
  state: 'idle' | 'preparing' | 'ready' | 'failed';
  ready: number;
  /** The active preset is one of them. */
  total: number;
  /** In the order they load. */
  presets: readonly { id: string; name: string; state: BankRowState }[];
  elapsedMs: number;
  /** One sentence that says what did not load and why. Also kept when the
   * previous presets came back after a change that failed. */
  failure?: string;
  /** The preset you hear, once audio runs. */
  playing?: string;
};

export const seconds = (ms: number) =>
  ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`;

/** The words of the reading and the bank button while a bank loads or after it
 * failed. Nothing once it is settled: the slot says more then. */
export function bankAlert(progress?: BankProgress) {
  if (progress?.state === 'preparing')
    return {
      mark: 'loading' as const,
      value:
        progress.total > 1
          ? `Preparing ${progress.ready}/${progress.total}`
          : 'Preparing',
    };
  // A single preset that fails has no bank to miss; its own message says why.
  if (progress?.state === 'failed' && progress.total > 1)
    return { mark: 'warning' as const, value: 'Not loaded' };
  return undefined;
}

/** One line for a hint or a heading. */
export function bankSummary(progress: BankProgress) {
  const { state, ready, total } = progress;
  if (state === 'preparing') {
    const current = progress.presets.find((p) => p.state === 'preparing');
    return (
      `${ready} of ${total} ready. ` +
      (current ? `Preparing ${current.name}.` : 'Starting audio.')
    );
  }
  if (state === 'failed')
    return progress.playing
      ? 'The bank did not load. Only the active preset is playing.'
      : 'The bank did not load.';
  return state === 'ready'
    ? `${ready} ${ready === 1 ? 'preset' : 'presets'} loaded in ${seconds(progress.elapsedMs)}.`
    : 'No presets are loaded.';
}

export const BANK_MARKS: Record<'loading' | 'warning', Icon> = {
  loading: CircleHalf,
  warning: Warning,
};
