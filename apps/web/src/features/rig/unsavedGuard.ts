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
type Ask = (name: string) => Promise<boolean>;

let ask: Ask | null = null;

/** The rig header answers while it is mounted. */
export function setUnsavedGuard(next: Ask | null) {
  ask = next;
}

/** Resolves true when it is fine to open `name` in place of the playing preset. */
export function confirmLeavingEdits(name: string): Promise<boolean> {
  return ask && !autoDiscard() ? ask(name) : Promise.resolve(true);
}
