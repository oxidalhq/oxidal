// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useSyncExternalStore } from 'react';

let attempt = 0;
const listeners = new Set<() => void>();

/** Asks every photo that did not load to try once more. */
export function retryPhotos() {
  attempt += 1;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const read = () => attempt;

/** Changes when photos that failed should try again. */
export const usePhotoAttempt = () =>
  useSyncExternalStore(subscribe, read, read);
