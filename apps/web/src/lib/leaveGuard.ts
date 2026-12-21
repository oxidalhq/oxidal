// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * One screen at a time can ask before the app navigates away from it, such
 * as the venue EQ with an unsaved edit. The guard receives the navigation and
 * returns true when it will run it itself after asking.
 * @see docs/media.md
 */
type Guard = (leave: () => void) => boolean;
let guard: Guard | null = null;

export function setLeaveGuard(next: Guard): () => void {
  guard = next;
  return () => {
    if (guard === next) guard = null;
  };
}

/** Navigate now, or after the current screen's guard agrees. */
export function leaveScreen(go: () => void) {
  if (guard?.(go)) return;
  go();
}
