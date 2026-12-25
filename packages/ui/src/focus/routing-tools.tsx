// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  DotsThree,
  GitBranch,
} from '@phosphor-icons/react';
import { useContext } from 'react';

import { Button } from '../components/ui/button';
import { useConfirm } from '../components/ui/confirm';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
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
import { KnobView } from './knob-view';
import { editPath, moveTarget } from './path-edit';
import { PathMix } from './path-mix';
import { type Block, nameOf } from './rig-model';
import type { Sound } from './session-model';

/** Matches the engine's whole-rig bound (`MAX_RIG_NODES` in oxidal-graph). */
const MAX_PATHS = 1024;

const MOVES = [
  { direction: 'left', label: 'Move left', Icon: ArrowLeft },
  { direction: 'right', label: 'Move right', Icon: ArrowRight },
  { direction: 'up', label: 'Path above', Icon: ArrowUp },
  { direction: 'down', label: 'Path below', Icon: ArrowDown },
] as const;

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
  const compact = useContext(KnobView) !== null;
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
  // The block panel and the canvas already add and delete blocks, so this
  // holds only where the block sits and how its path is mixed.
  if (compact)
    return (
      <div className="grid gap-3">
        <div className="flex items-center gap-1">
          <div
            className="flex gap-1"
            role="group"
            aria-label={'Move ' + nameOf(detail)}
          >
            {MOVES.filter(
              ({ direction }) =>
                owner || direction === 'left' || direction === 'right',
            ).map(({ direction, label, Icon }) => {
              const target = moveTarget(sound.route, detail.id, direction);
              return (
                <Button
                  key={direction}
                  variant="outline"
                  size="icon"
                  title={label}
                  aria-label={label}
                  disabled={!target}
                  onClick={() => target && move(detail.id, target)}
                >
                  <Icon />
                </Button>
              );
            })}
          </div>
          <Button
            className="ml-auto"
            variant="ghost"
            onClick={() => edit({ route: startBranch(sound.route, detail.id) })}
          >
            <GitBranch /> Split here
          </Button>
        </div>
        {owner && (
          <PathMix
            key={owner.id + ':' + branch}
            {...{ sound, owner, commit, edit }}
            index={branch}
            menu={
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={'More for path ' + name}
                  >
                    <DotsThree />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    disabled={count >= MAX_PATHS}
                    onSelect={() =>
                      edit({ route: addBranch(sound.route, owner.id) })
                    }
                  >
                    Add an empty path
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={count >= MAX_PATHS}
                    onSelect={() =>
                      edit(editPath(sound, owner, branch, 'copy'))
                    }
                  >
                    Copy this path
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() =>
                      edit({ route: joinSplit(sound.route, owner.id) })
                    }
                  >
                    Join paths in series
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void removePath()}>
                    Remove this path…
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            }
          />
        )}
        {dialog}
      </div>
    );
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
            {...{ sound, owner, commit, edit }}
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
