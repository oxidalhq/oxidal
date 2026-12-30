// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useSyncExternalStore } from 'react';

/**
 * The bank load or level check in progress. It belongs to the app, not to the
 * page that started it: leaving that page, or losing the connection for a
 * moment, must not drop a load the player confirmed.
 * @see docs/gapless-audio.md
 */
type BankRun = {
  busy: boolean;
  status: string;
  error: string;
  /** Set while levels are measured before a load: load without waiting. */
  loadNow?: () => void;
  /** Goes up by one each time a run ends. */
  finished: number;
};

const listeners = new Set<() => void>();
let run: BankRun = { busy: false, status: '', error: '', finished: 0 };

const set = (change: Partial<BankRun>) => {
  run = { ...run, ...change };
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const read = () => run;

export const useBankRun = () => useSyncExternalStore(subscribe, read, read);

/**
 * Start a run unless one is already going. `job` returns its closing words.
 * It can offer to stop measuring and load, and withdraws the offer with
 * `undefined`.
 */
export async function startBankRun(
  job: (
    status: (message: string) => void,
    offer: (loadNow: (() => void) | undefined) => void,
  ) => Promise<string>,
  explain: (cause: unknown) => string,
) {
  if (run.busy) return;
  set({ busy: true, status: '', error: '', loadNow: undefined });
  try {
    const status = await job(
      (message) => set({ status: message }),
      (loadNow) => set({ loadNow }),
    );
    set({
      busy: false,
      status,
      loadNow: undefined,
      finished: run.finished + 1,
    });
  } catch (cause) {
    set({
      busy: false,
      status: '',
      error: explain(cause),
      loadNow: undefined,
      finished: run.finished + 1,
    });
  }
}

/** Forget how the last run ended, once it has been shown. */
export function clearBankRun() {
  if (!run.busy && (run.status || run.error)) set({ status: '', error: '' });
}
