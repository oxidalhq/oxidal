// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { calibration, type CalibrationState } from '../../api';
import type { BankEntry } from '../../presetChoices';

/** Match only saved readings verified against this rig revision and output. */
export function verifiedLevels(state?: CalibrationState | null) {
  const rows = new Map<string, CalibrationState['entries']>();
  for (const sound of state?.entries ?? []) {
    const rig = sound.verified_rig;
    if (
      !rig ||
      !Number.isFinite(sound.lufs + sound.offset_db) ||
      sound.lufs <= -70
    )
      continue;
    const list = rows.get(rig.revision) ?? [];
    list.push(sound);
    rows.set(rig.revision, list);
  }
  return rows;
}

/** The next look at the device, or sooner when the player skips the rest. */
function pause(ms: number, skip?: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      skip?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    if (!skip?.aborted) skip?.addEventListener('abort', done);
  });
}

/**
 * Measures what is missing and waits for it. `skip` stops the device's
 * measuring and returns early: levels measured so far are kept, and nothing is
 * reported about the rest.
 */
export async function matchBankLevels(
  entries: BankEntry[],
  nameOf: (id: string) => string,
  status: (message: string) => void,
  signal: AbortSignal,
  skip?: AbortSignal,
) {
  const revisions = [...new Set(entries.map((entry) => entry.revision))];
  signal.throwIfAborted();
  status('Checking saved bank levels…');
  let state = await calibration({ run_bank: revisions }, signal);
  let missed = 0;
  let stopping = false;
  while (state?.progress.running) {
    const { done, total, current } = state.progress;
    status(
      skip?.aborted
        ? 'Stopping the level check. The bank loads next.'
        : total
          ? `Evening out bank levels · ${done} of ${total} scenes${current ? ' · ' + current : ''}`
          : 'Checking saved bank levels…',
    );
    // Stopping takes a moment; the count itself changes slowly.
    if (!skip?.aborted || stopping) await pause(stopping ? 500 : 2000, skip);
    signal.throwIfAborted();
    try {
      if (skip?.aborted && !stopping) {
        state = await calibration('cancel', signal);
        stopping = true;
      } else state = await calibration(undefined, signal);
      missed = 0;
    } catch (cause) {
      // The device carries on measuring through a short connection drop.
      if (signal.aborted || ++missed >= 5) throw cause;
      if (skip?.aborted) await pause(500);
    }
  }
  signal.throwIfAborted();
  if (skip?.aborted) return;
  if (!state)
    throw new Error('Bank level matching is unavailable on this device.');
  const { error, failed, done, total } = state.progress;
  if (error || failed?.length)
    throw new Error([error, failed?.[0]].filter(Boolean).join(' '));
  if (done < total)
    throw new Error('Level matching stopped before all scenes were checked.');
  const rows = verifiedLevels(state);
  // A different scene on the right revision cannot verify the starting sound.
  const missing = entries.filter(
    ({ revision, scene }) =>
      !rows
        .get(revision)
        ?.some(({ verified_rig: rig }) =>
          scene ? rig?.scene === scene : rig?.opening,
        ),
  );
  if (missing.length) {
    const names = missing
      .slice(0, 3)
      .map((e) => nameOf(e.revision))
      .join(', ');
    const extra = missing.length > 3 ? ` and ${missing.length - 3} more` : '';
    throw new Error(
      `No current measurement for ${names}${extra}. Check the starting scene and saved rig.`,
    );
  }
}
