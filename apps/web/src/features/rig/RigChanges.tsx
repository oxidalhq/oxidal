// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ClockCounterClockwise } from '@phosphor-icons/react';
import { type ReactNode, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { RigEditHistory } from '@oxidal/design-system/patterns/rig-edit-history';

import { MatchedComparison } from './MatchedComparison';
import { laneBlockId, rigBusy } from './mixedRigViewModel';
import type { RigViewProps } from './useMixedRigSession';
import { type RigChange, useRigChanges } from './useRigChanges';

const MESSAGES = {
  restored: 'The change did not go through. The previous values were restored.',
  partial:
    'Only part of the change went through. Check the effect values before trying again.',
};

/** What the chain bar shows about changes since the preset was saved. */
export type RigChangeTools = {
  /** How many changes are listed; 0 when nothing differs. */
  count: number;
  changedBlocks: Set<string>;
  showChanges: boolean;
  /** The list, each line with its own Undo. */
  list: ReactNode;
  compare: 'edited' | 'saved';
  onCompare: (to: 'edited' | 'saved') => void;
  compareDisabled: boolean;
  /** The saved sound is playing and the edits are held. */
  hearingSaved: boolean;
};

/**
 * What changed since the preset was saved, for the chain bar: a count that
 * opens the list (each line with its own Undo) and an Edited / Saved switch
 * to hear the saved sound and come back to your edits. The edits are held
 * while the saved sound plays; changing anything then counts as a new edit.
 * @see docs/interface.md
 */
export function useRigChangeTools({ rig, vm }: RigViewProps): RigChangeTools {
  const live = useRigChanges({ rig, vm });
  const control = vm.state.control;
  const scope = JSON.stringify([
    control?.session,
    control?.source_revision,
    control?.scene,
  ]);
  const [kept, setKept] = useState<{
    scope: string;
    changes: RigChange[];
  } | null>(null);
  const busy = useRef(false);
  const waiting = rigBusy(vm, rig);

  // Editing while the saved sound plays starts a new edit, and a different
  // preset or a save ends the comparison: drop the held edits either way.
  if (kept && (live.length > 0 || kept.scope !== scope)) setKept(null);
  const held = kept?.changes ?? null;
  const setHeld = (changes: RigChange[] | null) =>
    setKept(changes ? { scope, changes } : null);

  const shown = held ?? live;
  const unsaved = vm.changed || !!rig.copyOnEdit || shown.length > 0;
  const history = rig.canUndo || rig.canRedo;
  const historyReady = !waiting && rig.connected && !vm.draftCount;
  const viewing = held ? 'saved' : 'edited';

  const apply = async (
    changes: RigChange[],
    read: 'saved' | 'current',
    then: () => void,
  ) => {
    if (busy.current || !changes.length) return;
    const values = changes.flatMap(({ values }) =>
      values.map(({ target, [read]: value }) => [target, value] as const),
    );
    busy.current = true;
    try {
      if (await rig.setControlsTogether(values, MESSAGES)) then();
    } finally {
      busy.current = false;
    }
  };
  const compare = (to: 'edited' | 'saved') => {
    if (to === viewing) return;
    if (to === 'saved') void apply(live, 'saved', () => setHeld(live));
    else if (held) void apply(held, 'current', () => setHeld(null));
  };

  const changedBlocks = new Set(vm.changed ? rig.changedNative : undefined);
  if (rig.savedNodes) {
    const saved = new Set(rig.savedNodes.map((n) => n.id));
    for (const node of vm.nodes) {
      if (!saved.has(node.id)) changedBlocks.add(laneBlockId(node.id, ''));
    }
  }
  for (const change of shown) {
    for (const { target } of change.values) {
      if (!('node' in target) || target.kind === 'merge') continue;
      const block =
        target.kind === 'native'
          ? /^block:(.+):[^:]+$/.exec(target.parameter)?.[1]
          : undefined;
      changedBlocks.add(laneBlockId(target.node, block ?? ''));
    }
  }
  return {
    changedBlocks,
    count: shown.length,
    showChanges: unsaved || history,
    compare: viewing,
    onCompare: compare,
    // An added block or another amp has no saved value to switch to.
    compareDisabled: waiting || (!held && !live.length),
    hearingSaved: !!held,
    list: (
      <div className="grid gap-2">
        <p className="m-0 text-sm font-semibold">
          {unsaved ? 'Changes since saved' : 'Edit history'}
        </p>
        {unsaved && !shown.length && (
          <p className="m-0 text-sm text-muted-foreground">
            Another amp, cabinet or block. Edited / Saved only switches knobs,
            so use Undo to hear the saved sound.
          </p>
        )}
        {control &&
          (live.length > 0 || !!rig.copyOnEdit) &&
          !held &&
          !vm.draftCount &&
          vm.state.phase === 'running' && (
            <MatchedComparison
              key={JSON.stringify([scope, control.revision])}
              disabled={
                waiting || vm.protected || !!control.scene_transitioning
              }
              cursor={{
                session: control.session,
                revision: control.revision,
                source_revision: control.source_revision,
              }}
            />
          )}
        {shown.length > 0 && (
          <ul
            aria-label="Changes list"
            className="m-0 grid list-none gap-0 p-0"
          >
            {shown.map((change) => (
              <li
                key={change.key}
                className="grid min-h-10 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-border py-1 last:border-b-0"
              >
                <ClockCounterClockwise
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="min-w-0 font-mono text-xs break-words tabular-nums">
                  {change.text}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={waiting || !!held}
                  aria-label={`Undo: ${change.text}`}
                  onClick={() => void apply([change], 'saved', () => {})}
                >
                  Undo
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <RigEditHistory
            undo={rig.canUndo ? () => void rig.stepHistory(-1) : undefined}
            redo={rig.canRedo ? () => void rig.stepHistory(1) : undefined}
            disabled={!historyReady}
          />
          {history && vm.draftCount > 0 && (
            <span className="text-xs text-muted-foreground">
              Save or discard your scene updates first.
            </span>
          )}
          {unsaved && (
            <Button
              variant="outline"
              size="sm"
              disabled={
                waiting ||
                !!vm.draftCount ||
                !!vm.state.save?.running ||
                !!control?.scene_transitioning
              }
              onClick={() => {
                if (held && !vm.changed && !rig.copyOnEdit) setHeld(null);
                else rig.setDiscardOpening(vm.state);
              }}
            >
              Discard all changes…
            </Button>
          )}
        </div>
      </div>
    ),
  };
}
