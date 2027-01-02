// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import type { PathTool } from '@oxidal/design-system/widgets/path-tools';

import { comparePaths } from '../../api';
import { friendlyError } from '../../lib/friendlyError';
import type { IdStep } from '../../rigChain';
import { alignPaths } from '../../sceneEdit';
import { rigEditBusy } from './mixedRigViewModel';
import { alignPlan, heldText, matchPlan, type Sides } from './pathTools';
import type { RigViewProps } from './useMixedRigSession';

type Split = Exclude<IdStep, string>;
type Change = { delays: number[]; flip: boolean[] };

/**
 * Align paths and Match paths for one split of the rig that plays. Both need
 * audio, as the device compares the sound it has now.
 * @see docs/interface.md
 */
export function usePathTools(
  { rig, vm }: RigViewProps,
  split: Split | undefined,
) {
  const [working, setWorking] = useState<PathTool | null>(null);
  // The rig keeps the note: this panel is built again when a version loads.
  const { pathNote: done, setPathNote: setDone } = rig;
  const listening = useRef<AbortController | null>(null);
  const runs = useRef(0);
  const latest = useRef(rig);
  const revision = () => latest.current.current.current?.configured?.revision;
  useEffect(() => {
    latest.current = rig;
  });
  useEffect(() => () => listening.current?.abort(), [split?.split]);

  const control = vm.state.control;
  // A preset that an assistant built numbers its two sides.
  const numbered = control?.controls.some(
    (c) => c.target.kind === 'merge' && c.target.node === `${split?.merge}-0`,
  );
  const merges =
    vm.running && split
      ? (numbered ? ['0', '1'] : ['left', 'right']).map(
          (side) => `${split.merge}-${side}`,
        )
      : [];
  const row = (merge: string, port: number) =>
    control?.controls.find(
      (c) =>
        c.target.kind === 'merge' &&
        c.target.node === merge &&
        c.target.port === port,
    );
  const paths = (split?.branches ?? []).map((_, port) =>
    merges.map((merge) => row(merge, port)),
  );
  if (
    !split ||
    !control ||
    paths.length < 2 ||
    paths.some((sides) => sides.length < 2 || sides.some((side) => !side))
  )
    return null;
  const gains = paths.map(([l, r]): Sides => [l!.value, r!.value]);
  const delays = split.delays ?? [];

  /** One new version of the preset with these delays and polarities. */
  const write = (change: Change) =>
    rig.rebuild(
      ({ opened, live, name }) =>
        alignPaths(opened, merges, change, live, name),
      { discoverPlugins: false, keepLiveSound: true },
    );
  const set = (values: readonly (Sides | null)[]) =>
    rig.setPathSides(
      values.flatMap((sides, path) =>
        sides
          ? sides.map(
              (
                value,
                side,
              ): [
                NonNullable<typeof control>['controls'][number]['target'],
                number,
              ] => [paths[path]![side]!.target, value],
            )
          : [],
      ),
    );

  const run = async (tool: PathTool) => {
    const mine = ++runs.current;
    const stale = () => mine !== runs.current;
    const abort = new AbortController();
    listening.current?.abort();
    listening.current = abort;
    setWorking(tool);
    setDone(null);
    try {
      const heard = await comparePaths(
        {
          session: control.session,
          revision: control.revision,
          source_revision: control.source_revision,
          left: merges[0]!,
          right: merges[1]!,
        },
        abort.signal,
      );
      if (abort.signal.aborted) return;
      // From here the rig changes and may load again, which hides the split for
      // a moment. That must not cancel the note and its Undo.
      listening.current = null;
      if (tool === 'match') {
        const { change, note } = matchPlan(heard, gains);
        if (change) await set(change);
        if (stale()) return;
        setDone({
          note,
          split: split.split,
          revision: revision(),
          undo: change?.map((to, i) => (to ? gains[i]! : null)),
        });
        return;
      }
      const { change, note } = alignPlan(heard, gains, delays);
      const before = revision();
      if (change) await write(change);
      if (stale()) return;
      const now = revision();
      // The rig says by itself why a change did not go through.
      if (change && now === before) return;
      setDone({
        note,
        split: split.split,
        revision: now,
        undo: change ? 'version' : undefined,
      });
    } catch (cause) {
      if (!abort.signal.aborted)
        setDone({
          note: friendlyError(cause, 'compare these paths'),
          split: split.split,
        });
    } finally {
      if (!stale()) setWorking(null);
    }
  };
  const current =
    done?.split === split.split &&
    (!done.revision || done.revision === rig.matching?.revision)
      ? done
      : null;
  const undo = current?.undo;
  return {
    /** Two paths sound now, so there is something to compare. */
    together:
      gains.filter(([l, r]) => Math.max(Math.abs(l), Math.abs(r)) > 0).length >
      1,
    tools: {
      working,
      disabled: rigEditBusy(vm, rig),
      note: current?.note,
      held: heldText(delays),
      onRun: (tool: PathTool) => void run(tool),
      onUndo:
        undo &&
        (() => {
          setDone(null);
          if (undo === 'version') rig.stepHistory(-1);
          else void set(undo);
        }),
      onClearDelay: () => {
        setDone(null);
        void write({
          delays: paths.map(() => 0),
          flip: paths.map(() => false),
        });
      },
    },
  };
}
