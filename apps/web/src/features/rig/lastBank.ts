// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { MidiMap } from '../../api';
import type { BankEntry } from '../../presetChoices';

type Bank = {
  entries: BankEntry[];
  names: Map<string, string>;
  /** Footswitch labels are part of the panel's height. */
  mapping?: MidiMap;
};
const KEY = 'oxidal.bank.last';
let last: Bank | undefined;

/** The last answer about the bank, kept on this screen's device, so opening
 * Perform or Gig Mode shows it at once, also after a reload, instead of pushing the scene switches down when it arrives. */
export function lastBank() {
  if (last) return last;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (Array.isArray(saved?.entries) && Array.isArray(saved.names))
      last = { ...saved, names: new Map(saved.names) };
  } catch {
    /* The bank is read from the device in a moment. */
  }
  return last;
}
export function rememberBank(bank: Bank | undefined) {
  last = bank;
  try {
    if (!bank) return localStorage.removeItem(KEY);
    // Only the bank's own names: a Library can hold hundreds.
    const names = bank.entries.flatMap(({ revision }) => {
      const name = bank.names.get(revision);
      return name ? [[revision, name]] : [];
    });
    localStorage.setItem(KEY, JSON.stringify({ ...bank, names }));
  } catch {
    /* Remembering is a comfort, not a need. */
  }
}
