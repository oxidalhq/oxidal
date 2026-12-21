// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Button } from '../components/ui/button';
import { useConfirm } from '../components/ui/confirm';
import {
  addBranch,
  blocksOf,
  branchName,
  getList,
  isSplit,
  joinSplit,
  locate,
  startBranch,
} from '../lib/route';
import type { RouteAt } from '../lib/route-graph';
import { editPath, moveTarget } from './path-edit';
import { PathMix } from './path-mix';
import { type Block, nameOf } from './rig-model';
import type { Sound } from './session-model';

/** Matches the engine's whole-rig bound (`MAX_RIG_NODES` in oxidal-graph). */
const MAX_PATHS = 1024;

export function RoutingTools({
  sound,
  detail,
  edit,
  close,
  add,
  move,
  remove,
  select,
}: {
  sound: Sound;
  detail: Block;
  edit: (patch: Partial<Sound>) => void;
  close: () => void;
  add: (at: RouteAt) => void;
  move: (id: string, at: RouteAt) => void;
  remove: (id: string) => void;
  select: (id: string | null) => void;
}) {
  const { ask, dialog } = useConfirm();
  const where = locate(sound.route, detail.id);
  if (!where) return null;
  const { path, index } = where;
  const step = path.length
    ? getList(sound.route, path.slice(0, -2))[path.at(-2)!]
    : null;
  const owner = step && isSplit(step) ? step : null;
  const branch = path.at(-1) ?? 0;
  const count = owner?.branches.length ?? 0;
  const name = owner ? branchName(owner, branch) : '';
  function commit(patch: Partial<Sound>) {
    edit(patch);
    close();
  }
  async function removePath() {
    if (!owner) return;
    const n = blocksOf(owner.branches[branch]!).length;
    if (
      !(await ask({
        title: 'Remove path ' + name + '?',
        body:
          'Remove ' +
          n +
          (n === 1 ? ' block' : ' blocks') +
          ' from this preset and every scene?',
        confirm: 'Remove path',
        destructive: true,
      }))
    )
      return;
    commit(editPath(sound, owner, branch, 'remove'));
    select(null);
  }
  return (
    <div className="grid gap-3">
      <h3>{nameOf(detail)}</h3>
      <div
        className="grid grid-cols-2 gap-2"
        role="group"
        aria-label="Move block"
      >
        {(['left', 'right', 'up', 'down'] as const).map((direction) => {
          const labels = {
            left: 'Move left',
            right: 'Move right',
            up: 'Path above',
            down: 'Path below',
          };
          if (!owner && (direction === 'up' || direction === 'down'))
            return null;
          const target = moveTarget(sound.route, detail.id, direction);
          return (
            <Button
              key={direction}
              variant="outline"
              disabled={!target}
              onClick={() => {
                if (target) move(detail.id, target);
                close();
              }}
            >
              {labels[direction]}
            </Button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          onClick={() => {
            close();
            add(where);
          }}
        >
          Add before
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            close();
            add({ path, index: index + 1 });
          }}
        >
          Add after
        </Button>
      </div>
      <Button
        variant="outline"
        onClick={() => commit({ route: startBranch(sound.route, detail.id) })}
      >
        Split here
      </Button>
      {owner && (
        <>
          <PathMix
            key={owner.id + ':' + branch}
            {...{ sound, owner, commit }}
            index={branch}
          />
          <p className="text-sm">
            Path {name} · {branch + 1} of {count}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              disabled={count >= MAX_PATHS}
              onClick={() =>
                commit({ route: addBranch(sound.route, owner.id) })
              }
            >
              Add path
            </Button>
            <Button
              variant="outline"
              disabled={count >= MAX_PATHS}
              onClick={() => commit(editPath(sound, owner, branch, 'copy'))}
            >
              Copy path
            </Button>
          </div>
          {count >= MAX_PATHS && <p>A split holds up to {MAX_PATHS} paths.</p>}
          <Button
            variant="outline"
            onClick={() => commit({ route: joinSplit(sound.route, owner.id) })}
          >
            Join paths in series
          </Button>
          <Button variant="ghost" onClick={() => void removePath()}>
            Remove path
          </Button>
        </>
      )}
      <Button variant="outline" onClick={() => remove(detail.id)}>
        Remove block
      </Button>
      {dialog}
    </div>
  );
}
