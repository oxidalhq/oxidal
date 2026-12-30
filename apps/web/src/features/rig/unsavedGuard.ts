// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { autoDiscard } from '@oxidal/design-system/lib/rig-preferences';

/**
 * Asks before a Library action replaces the playing preset while it has
 * unsaved edits. The rig header knows what is unsaved and owns the question;
 * without a rig on screen nothing is asked.
 * @see docs/interface.md
 */
export type Leaving = 'nothing to lose' | 'discard' | 'stay';
type Ask = (name: string) => Promise<Leaving>;

let ask: Ask | null = null;

/** The rig header answers while it is mounted. */
export function setUnsavedGuard(next: Ask | null) {
  ask = next;
}

/** Resolves true when it is fine to open `name` in place of the playing preset. */
export async function confirmLeavingEdits(name: string): Promise<boolean> {
  return (await reviewLeavingEdits(name)) !== 'stay';
}

/** The same question, for a device request that must say the edits may go. */
export function reviewLeavingEdits(name: string): Promise<Leaving> {
  if (autoDiscard()) return Promise.resolve('discard');
  return ask ? ask(name) : Promise.resolve('nothing to lose');
}
