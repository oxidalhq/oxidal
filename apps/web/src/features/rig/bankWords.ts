// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { rigContextFigures } from '@oxidal/design-system/patterns/rig-figures';

import { rigBusy } from './mixedRigViewModel';
import type { RigViewProps } from './useMixedRigSession';

/** Why the bank cannot be loaded again now; nothing when it can. */
export function loadBankWaits({ rig, vm }: RigViewProps) {
  // Protect allows a restart only to bring back a sound that has failed.
  if (vm.protected && vm.state.phase !== 'failed')
    return 'Protect is on. Turn Protect off to load the bank again.';
  if (!rig.connected) return 'Reconnect to Oxidal to load the bank again.';
  if (rigBusy(vm, rig))
    return 'Finish the current change to load the bank again.';
  return undefined;
}

/** The side reading's words, such as "5 of 32", for the bank button. */
export function bankSlot(
  { state, running }: RigViewProps['vm'],
  bank: readonly string[] | undefined,
) {
  if (!running) return undefined;
  return rigContextFigures({
    bank,
    revision: state.configured?.revision,
    prepared: state.control?.prepared,
  })[0]?.value;
}
