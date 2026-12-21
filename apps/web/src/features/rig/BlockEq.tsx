// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { rigAudioCommand } from '../../api';
import { LiveEq } from '../../LiveEq';
import type { RigViewProps } from './useMixedRigSession';

/** Live EQ for the selected block in a mixed chain. */
export function BlockEq({ rig, vm }: RigViewProps) {
  const {
    accept,
    busy,
    connected,
    edit,
    generation: generationRef,
    readError,
    sending: sendingRef,
    setEqBusy,
  } = rig;
  const {
    eqBlock,
    eqBlocks,
    measuring,
    modelPending,
    running,
    selected,
    state,
    wholeNative,
  } = vm;
  const control = state.control;
  if (!running || !selected || !control || !eqBlock) return null;
  return (
    <LiveEq
      key={`${control.session}:${control.scene ?? ''}:${state.configured?.revision}:${selected.id}:${eqBlock.block_id}`}
      state={{ ...state, eq: eqBlocks }}
      blockId={eqBlock.block_id}
      disabled={
        !connected ||
        busy ||
        !!edit ||
        !!readError ||
        modelPending ||
        !!measuring
      }
      onEditing={(editing) => {
        generationRef.current++;
        sendingRef.current = editing;
        setEqBusy(editing);
      }}
      onChange={accept}
      gesture={
        wholeNative
          ? async (current, edit) => {
              const next = await rigAudioCommand(current, {
                kind: 'authoring',
                command: {
                  session: current.control!.session,
                  expected_revision: current.control!.revision,
                  node: selected.id,
                  action: { kind: 'gesture', edit },
                },
              });
              return {
                ...next,
                eq:
                  next.control?.eq?.find((e) => e.node === selected.id)
                    ?.blocks ?? [],
              };
            }
          : undefined
      }
      send={async (current, edit) => {
        const next = wholeNative
          ? await rigAudioCommand(current, {
              kind: 'authoring',
              command: {
                session: current.control!.session,
                expected_revision: current.control!.revision,
                node: selected.id,
                action: {
                  kind: 'eq',
                  block_id: eqBlock.block_id,
                  edit,
                },
              },
            })
          : await rigAudioCommand(current, {
              kind: 'eq',
              command: {
                session: current.control!.session,
                expected_revision: current.control!.revision,
                node: selected.id,
                block_id: eqBlock.block_id,
                edit,
              },
            });
        return {
          ...next,
          eq:
            next.control?.eq?.find((e) => e.node === selected.id)?.blocks ?? [],
        };
      }}
    />
  );
}
