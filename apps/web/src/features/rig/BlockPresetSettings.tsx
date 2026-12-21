// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { NativeAuthoring } from '../../NativeAuthoring';
import type { RigViewProps } from './useMixedRigSession';

/** Routing and engine settings for a selected native block or preset. */
export function BlockPresetSettings({ rig, vm }: RigViewProps) {
  const { busy, command, current, edit } = rig;
  const { eqBlock, running, selected, state, unavailable } = vm;
  const control = state.control;
  const authoring = control?.authoring?.find(
    (row) => row.node === selected?.id,
  );
  if (!running || !selected || !control || !authoring) return null;
  return (
    <NativeAuthoring
      collapseSettings
      key={`${control.session}:${selected.id}`}
      status={authoring.status}
      selectedBlock={eqBlock?.block_id}
      disabled={unavailable || !!edit}
      busy={busy}
      session={control.session}
      revision={control.revision}
      author={async (action) => {
        const cursor = current.current?.control;
        if (!cursor) return;
        await command({
          kind: 'authoring',
          command: {
            session: cursor.session,
            expected_revision: cursor.revision,
            node: selected.id,
            action,
          },
        });
      }}
    />
  );
}
