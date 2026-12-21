// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import {
  type MidiAction,
  midiAction,
  type MidiMap,
  type RigAudioState,
} from '../../api';
import { bankControllers } from './bankController';

/** Perform and the rig meters follow the same confirmed device switch roles. */
export function useBankControllers(
  mapping: MidiMap | undefined,
  control: RigAudioState['control'],
) {
  const [roles, setRoles] = useState<MidiAction['auto_scenes']>();
  useEffect(() => {
    if (!mapping?.bank_profiles?.some((p) => p.auto_scene)) return;
    let initial = true;
    const receive = (event: Event) => {
      initial = false;
      setRoles((event as CustomEvent<MidiAction['auto_scenes']>).detail);
    };
    window.addEventListener('oxidal-bank-roles', receive);
    void midiAction()
      .then((action) => {
        if (initial) setRoles(action.auto_scenes ?? []);
      })
      .catch(() => {
        if (initial) setRoles(undefined);
      });
    return () => {
      initial = false;
      window.removeEventListener('oxidal-bank-roles', receive);
    };
  }, [mapping]);
  return bankControllers(
    mapping?.bank_profiles,
    control,
    roles?.filter((role) => role.map_revision === mapping?.revision),
  );
}
