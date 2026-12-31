// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { BankEntry } from '../../presetChoices';

type Bank = { entries: BankEntry[]; names: Map<string, string> };
let last: Bank | undefined;

/** The last answer about the bank, so opening Perform or Gig Mode shows it at
 * once instead of pushing the scene switches down when it arrives. */
export const lastBank = () => last;
export function rememberBank(bank: Bank | undefined) {
  last = bank;
}
