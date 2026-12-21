// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type { RigControl } from '../../api';
import { key, rigLocked } from './mixedRigViewModel';
import { useLv2Catalog } from './useLv2Controls';
import type { RigViewProps } from './useMixedRigSession';

type Pending = { scope: string; target: RigControl['target']; value: number };
function identity(state: RigViewProps['vm']['state']) {
  const c = state.control;
  return JSON.stringify([
    c?.session,
    c?.source_revision,
    state.configured?.revision,
    c?.scene,
  ]);
}

// All panels address the same worker. Keep just the newest value for each
// target while a command is in flight. Never reuse a queued edit in a new rig.
export function useBlockQueue({ rig, vm }: RigViewProps) {
  const plugins = useLv2Catalog({ rig, vm });
  const scope = identity(vm.state);
  const held =
    vm.controlsHeld ||
    rigLocked(rig) ||
    !!rig.switching ||
    !!rig.awaitingControl;
  const [dragged, setDragged] = useState<Record<string, number>>({});
  const [previous, remember] = useState({ scope, held });
  if (previous.scope !== scope || previous.held !== held) {
    remember({ scope, held });
    setDragged({});
  }
  const waiting = useRef(new Map<string, Pending>());
  const sending = useRef(false);
  const live = useRef(false);
  useLayoutEffect(() => {
    live.current = !held;
    const pending = waiting.current;
    return () => {
      live.current = false;
      pending.clear();
    };
  }, [scope, held]);
  const flush = useCallback(async () => {
    if (
      sending.current ||
      rig.sending.current ||
      !live.current ||
      !waiting.current.size
    )
      return;
    sending.current = true;
    try {
      for (const [id, next] of waiting.current) {
        waiting.current.delete(id);
        const current = rig.current.current;
        const c = current?.control;
        if (
          !live.current ||
          !current ||
          current.phase !== 'running' ||
          !c ||
          identity(current) !== next.scope ||
          !c.controls.some((item) => key(item) === id)
        )
          continue;
        const confirmed = await rig.command({
          kind: 'control',
          command: {
            session: c.session,
            expected_revision: c.revision,
            target: next.target,
            value: next.value,
          },
        });
        if (!confirmed) {
          waiting.current.clear();
          break;
        }
      }
    } finally {
      sending.current = false;
      setDragged({});
    }
  }, [rig]);
  useEffect(() => {
    void flush();
  }, [flush]);
  const writeControl = (target: RigControl | undefined, value: number) => {
    if (
      !target ||
      held ||
      !vm.state.control ||
      !live.current ||
      !rig.current.current ||
      identity(rig.current.current) !== scope
    )
      return;
    const id = key(target);
    setDragged((d) => ({ ...d, [scope + id]: value }));
    waiting.current.set(id, { scope, target: target.target, value });
    void flush();
  };
  const shown = (c: { target: unknown; value: number }) =>
    !held ? (dragged[scope + JSON.stringify(c.target)] ?? c.value) : c.value;
  return { plugins, writeControl, shown, controlsBusy: held };
}
export const BlockContext = createContext<ReturnType<
  typeof useBlockQueue
> | null>(null);
export function useBlockControls() {
  const value = useContext(BlockContext);
  if (!value) throw new Error('Block controls require a rig workspace.');
  return value;
}
