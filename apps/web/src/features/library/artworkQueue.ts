// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { presetArtwork, saveArtwork } from '../../api';

// The device handles one picture download at a time. Share its queue between
// Library and the Rig picker so browsing many rows does not lose requests.
let pending: Promise<void> = Promise.resolve();
const readers = Array.from({ length: 4 }, () => Promise.resolve());
let nextReader = 0;

/** Bound preset-file reads while many picker rows are mounted at once. */
export function readArtwork(id: string, owned: boolean, signal: AbortSignal) {
  const index = nextReader++ % readers.length;
  const next = readers[index]!.then(() => {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return presetArtwork(id, owned, signal);
  });
  readers[index] = next.then(
    () => {},
    () => {},
  );
  return next;
}

export function queueArtwork(
  id: string,
  owned: boolean,
  key: string,
  signal: AbortSignal,
  model = false,
) {
  const next = pending.then(async () => {
    if (signal.aborted) return;
    if (model) await saveArtwork(id, owned, key, signal, true);
    else await saveArtwork(id, owned, key, signal);
  });
  pending = next.catch(() => {});
  return next;
}
