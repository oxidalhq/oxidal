// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { RigAudioAction, RigAudioState } from '../../api';
import { laneBlockId } from './mixedRigViewModel';
import { HISTORY_LIMIT } from './rigHistory';

type Control = NonNullable<RigAudioState['control']>;
type Authoring = Extract<RigAudioAction, { kind: 'authoring' }>['command'];
type Step = {
  node: string;
  size?: { target: string; before: number; after: number };
};
type Pending = { command: Authoring; direction?: -1 | 1 };
export type NativeHistory = {
  control: Control;
  original: Control;
  past: Step[];
  future: Step[];
  pending?: Pending;
};

function row(control: Control, node: string) {
  return control.authoring?.find((r) => r.node === node)?.status;
}
function setting(control: Control, node: string, target: string) {
  return row(control, node)?.settings?.find((s) => s.target === target)?.value;
}

// Prepared edits can return "starting" before a replacement worker reports
// its controls. Only move the cursor on confirmed readback from this preset.
export function observeNative(
  previous: NativeHistory | null,
  state: RigAudioState,
  request?: Pending,
): NativeHistory | null {
  const control = state.control;
  const pending = request ?? previous?.pending;
  if (
    !control ||
    state.phase !== 'running' ||
    control.source_revision !== state.configured?.revision
  ) {
    if (
      !previous ||
      state.phase !== 'starting' ||
      !pending ||
      previous.control.source_revision !== state.configured?.revision
    )
      return null;
    return { ...previous, pending };
  }
  const fresh: NativeHistory = {
    control,
    original: control,
    past: [],
    future: [],
  };
  if (
    !previous ||
    previous.control.source_revision !== control.source_revision ||
    (previous.control.session !== control.session && !pending)
  )
    return fresh;
  const old = previous.control;
  const next: NativeHistory = { ...previous, control, pending: undefined };
  if (old.session === control.session && old.revision === control.revision) {
    return previous.pending ? next : previous;
  }
  const changed =
    control.authoring?.filter(
      (r) => r.status.working !== row(old, r.node)?.working,
    ) ?? [];
  const node =
    pending?.command.node ??
    (changed.length === 1 ? changed[0]?.node : undefined);
  if (!node) return changed.length ? { ...next, past: [], future: [] } : next;
  const status = row(control, node);
  const prior = row(old, node);
  if (!status || !prior || status.gesture) return next;
  const action = pending?.command.action;
  const target =
    action?.kind === 'parameter' && action.parameter.endsWith(':slimSize')
      ? action.parameter
      : undefined;
  const before = target && setting(old, node, target);
  const after = target && setting(control, node, target);
  const size =
    target &&
    typeof before === 'number' &&
    typeof after === 'number' &&
    before !== after
      ? { target, before, after }
      : undefined;
  if (
    target &&
    (!size ||
      action?.kind !== 'parameter' ||
      Math.fround(action.value) !== Math.fround(size.after))
  )
    return next;
  const direction =
    pending?.direction ??
    (action?.kind === 'undo' ? -1 : action?.kind === 'redo' ? 1 : undefined);
  if (direction) {
    const from = direction < 0 ? 'past' : 'future';
    const to = direction < 0 ? 'future' : 'past';
    const step = previous[from].at(-1);
    if (
      step?.node === node &&
      (step.size
        ? setting(control, node, step.size.target) ===
          (direction < 0 ? step.size.before : step.size.after)
        : status.working !== prior.working ||
          status.can_undo !== prior.can_undo ||
          status.can_redo !== prior.can_redo)
    ) {
      next[from] = previous[from].slice(0, -1);
      next[to] = [...previous[to], step];
    }
  } else if (size || (status.can_undo && status.working !== prior.working)) {
    next.past = [...previous.past, { node, size }].slice(-HISTORY_LIMIT);
    next.future = [];
  }
  return next;
}

// The engine has one stack per native host. Focus follows edit order, even
// after the player selects another host or closes its form.
export function nativeStep(
  history: NativeHistory | null,
  control: Control,
  step: -1 | 1,
  selected?: string,
) {
  if (
    history &&
    (history.pending ||
      history.control.session !== control.session ||
      history.control.source_revision !== control.source_revision ||
      history.control.revision !== control.revision)
  )
    return;
  const flag = step < 0 ? 'can_undo' : 'can_redo';
  const entry = history?.[step < 0 ? 'past' : 'future'].at(-1);
  // A new edit in a different host invalidates the previous redo branch.
  if (step > 0 && !entry && history?.past.length) return;
  const available = control.authoring?.filter((r) => r.status[flag]) ?? [];
  const node =
    entry?.node ??
    (available.length === 1
      ? available[0]?.node
      : available.find((r) => r.node === selected)?.node);
  if (!node) return;
  const status = row(control, node);
  if (!status || status.gesture || status.history_error) return;
  const size = entry?.size;
  if (
    size &&
    setting(control, node, size.target) !==
      (step < 0 ? size.after : size.before)
  )
    return;
  const base = {
    node,
    session: control.session,
    expected_revision: control.revision,
  };
  if (status[flag])
    return {
      ...base,
      action: { kind: step < 0 ? ('undo' as const) : ('redo' as const) },
    };
  // Some workers restore the size but have no checkpoint history. Only an
  // observed transition with an exact current value is reversible here.
  if (size)
    return {
      ...base,
      action: {
        kind: 'parameter' as const,
        parameter: size.target,
        value: step < 0 ? size.before : size.after,
      },
    };
}

export function changedNativeBlocks(history: NativeHistory | null) {
  const result = new Set<string>();
  if (!history) return result;
  const { original, control } = history;
  for (const { node, status } of control.authoring ?? []) {
    for (const s of status.settings ?? []) {
      const block = /^block:(.+):slimSize$/.exec(s.target)?.[1];
      const initial = setting(original, node, s.target);
      if (block && initial !== undefined && initial !== s.value)
        result.add(laneBlockId(node, block));
    }
  }
  for (const { node, blocks } of control.eq ?? []) {
    const saved = original.eq?.find((r) => r.node === node)?.blocks;
    for (const b of blocks) {
      const old = saved?.find((o) => o.block_id === b.block_id);
      if (old && JSON.stringify(old.eq) !== JSON.stringify(b.eq))
        result.add(laneBlockId(node, b.block_id));
    }
  }
  return result;
}
