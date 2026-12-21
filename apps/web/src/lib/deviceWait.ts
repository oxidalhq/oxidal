// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Shown while startup playback, or a session that lost its interface, waits
 * for the interface to be connected. The device starts audio by itself.
 * @see docs/audio.md
 */
export const WAITING_FOR_DEVICE =
  'Connect and power on your audio interface. Audio starts by itself as soon as it is detected; choosing another action cancels the wait.';
