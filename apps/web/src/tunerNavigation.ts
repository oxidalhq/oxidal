// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

export const OPEN_TUNER_EVENT = 'oxidal-open-tuner';

/** Opens the tuner from any Rig control; App owns the dialog. */
export function requestTuner() {
  window.dispatchEvent(new Event(OPEN_TUNER_EVENT));
}
