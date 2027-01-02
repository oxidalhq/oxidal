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
  Plus,
} from '@phosphor-icons/react';
import { useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@oxidal/design-system/components/dropdown-menu';
import { ActionRow } from '@oxidal/design-system/components/form-layout';
import { Caption } from '@oxidal/design-system/components/text';
import { PathTools } from '@oxidal/design-system/widgets/path-tools';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import {
  chainRoute,
  findSplit,
  type IdStep,
  routeAfter,
  routeSpot,
} from '../../rigChain';
import {
  routeAddPath,
  routeDuplicate,
  routePath,
  routeSplitAddPath,
} from '../../rigRoute';
import { blockRouting } from './blockRouting';
import { rigBusy, rigEditBusy } from './mixedRigViewModel';
import { PathLevel } from './PathLevel';
import type { RigViewProps } from './useMixedRigSession';
import { usePathTools } from './usePathTools';

const blocksOn = (steps: IdStep[]): number =>
  steps.reduce(
    (n, s) =>
      n +
      (typeof s === 'string'
        ? 1
        : s.branches.reduce((m, b) => m + blocksOn(b), 0)),
    0,
  );

/**
 * Where the selected block sits and how its paths are mixed. It takes the
 * place of the block's knobs in the same panel, so the rig above stays in view
 * while the block moves.
 * @see docs/interface.md
 */
export function FocusRouting({
  rig,
  vm,
  onDone,
}: RigViewProps & { onDone?: () => void }) {
  const [removing, setRemoving] = useState<{
    split: string;
    path: number;
    effects: number;
  } | null>(null);
  const facts = blockRouting(rig, vm);
  // A rig whose paths cannot be edited here, such as one an assistant built or
  // one with scenes that blend them, can still have them lined up. The map's
  // own route is for drawing only, so the preset says which paths these are.
  const graph = rig.matching?.manifest.oxidal?.graph;
  const route = vm.fullRoute ?? (graph ? chainRoute(graph, true) : null);
  const compared = usePathTools(
    { rig, vm },
    findSplit(
      route,
      routeSpot(route, vm.selected?.id ?? '')?.owners.at(-1)?.split,
    ),
  );
  if (!facts || !vm.selected || !vm.selectedView) return null;
  const { owner, movable, removable, routable, inSplit, full, why } = facts;
  const { id } = vm.selected;
  const { label } = vm.selectedView;
  const busy = rigBusy(vm, rig);
  const waits = rigEditBusy(vm, rig);
  const split = inSplit ? findSplit(vm.fullRoute, owner!.split) : undefined;
  const after =
    vm.editable || vm.sceneMixRouting ? routeAfter(vm.fullRoute, id) : null;
  const gain = (path: number, side: string) =>
    vm.state.control?.controls.find(
      (c) =>
        c.target.kind === 'merge' &&
        c.target.node === `${split!.merge}-${side}` &&
        c.target.port === path,
    );
  const moves = [
    {
      name: `Move ${label} left`,
      Icon: ArrowLeft,
      off: vm.place.first,
      run: () => rig.shift(id, -1),
    },
    {
      name: `Move ${label} right`,
      Icon: ArrowRight,
      off: vm.place.last,
      run: () => rig.shift(id, 1),
    },
    ...(owner
      ? [
          {
            name: `Move ${label} to the path above`,
            Icon: ArrowUp,
            off: owner.path === 0,
            run: () => rig.shiftPath(id, -1),
          },
          {
            name: `Move ${label} to the path below`,
            Icon: ArrowDown,
            off: owner.path === owner.paths - 1,
            run: () => rig.shiftPath(id, 1),
          },
        ]
      : []),
  ];
  const removePath = (from: string, path: number) => {
    setRemoving(null);
    void rig.editChain((route) => routePath(route, from, path, 'remove'));
  };
  const actions = (
    <>
      {split && (
        <Button
          variant="ghost"
          size="sm"
          disabled={waits || full}
          onClick={() =>
            void rig.editChain((route) => routeSplitAddPath(route, split.split))
          }
        >
          <Plus /> Add path
        </Button>
      )}
      {routable && (
        <Button
          variant="ghost"
          size="sm"
          disabled={waits}
          title={
            vm.selectedView.block.kind === 'cab'
              ? 'Starts a dual cab: the empty path takes a second cab.'
              : undefined
          }
          onClick={() => void rig.editChain((route) => routeAddPath(route, id))}
        >
          <GitBranch /> Split here
        </Button>
      )}
    </>
  );
  return (
    <div
      className="grid min-w-0 gap-2"
      role="group"
      aria-label={`Routing for ${label}`}
    >
      <div className="flex items-center gap-1">
        {movable && (
          <div
            className="flex gap-px"
            role="group"
            aria-label={`Move ${label}`}
          >
            {moves.map(({ name, Icon, off, run }) => (
              <Button
                key={name}
                variant="outline"
                size="icon"
                title={name}
                aria-label={name}
                disabled={waits || off}
                onClick={() => void run()}
              >
                <Icon />
              </Button>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-1">
          {(movable || removable || after) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`More for ${label}`}
                >
                  <DotsThree />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {after && (
                  <DropdownMenuItem
                    disabled={waits}
                    onSelect={() =>
                      rig.setCanvasChoice({ kind: 'gap', at: after })
                    }
                  >
                    Add after…
                  </DropdownMenuItem>
                )}
                {movable && (
                  <>
                    <DropdownMenuItem
                      disabled={waits}
                      onSelect={() =>
                        rig.setCanvasChoice({ kind: 'replace', id })
                      }
                    >
                      Replace…
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={waits}
                      onSelect={() =>
                        void rig.editChain((route) => routeDuplicate(route, id))
                      }
                    >
                      Duplicate
                    </DropdownMenuItem>
                  </>
                )}
                {removable && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={waits || vm.protected}
                      onSelect={() => {
                        onDone?.();
                        // Undo brings it back, as from the block's own bar.
                        void rig.deleteBlock(id, label);
                      }}
                    >
                      Delete {label}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {onDone && (
            <Button variant="outline" onClick={onDone}>
              Done
            </Button>
          )}
        </div>
      </div>
      {split && (
        <div className="grid min-w-0 gap-1" role="group" aria-label="Path mix">
          {split.branches.map((branch, path) => {
            const left = gain(path, 'left');
            const right = gain(path, 'right');
            const menu = (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0"
                    aria-label={`More for path ${path + 1}`}
                  >
                    <DotsThree />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    disabled={waits || full}
                    onSelect={() =>
                      void rig.editChain((route) =>
                        routePath(route, split.split, path, 'copy'),
                      )
                    }
                  >
                    Copy path {path + 1}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={waits}
                    onSelect={() => {
                      const effects = blocksOn(branch);
                      if (effects)
                        setRemoving({ split: split.split, path, effects });
                      else removePath(split.split, path);
                    }}
                  >
                    Remove path {path + 1}
                    {blocksOn(branch) > 0 && '…'}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            );
            // A stopped rig has no live levels; its paths can still be edited.
            return left && right ? (
              <PathLevel
                key={`${split.merge}:${path}`}
                id={`${split.merge}:${path}`}
                path={path + 1}
                left={left.value}
                right={right.value}
                maximum={left.maximum}
                selected={path === owner!.path}
                disabled={busy}
                onCommit={(l, r) =>
                  rig.setPathSides([
                    [left.target, l],
                    [right.target, r],
                  ])
                }
              >
                {menu}
              </PathLevel>
            ) : (
              <div
                key={`${split.merge}:${path}`}
                className="flex items-center justify-between px-2 text-sm"
              >
                Path {path + 1}
                {menu}
              </div>
            );
          })}
        </div>
      )}
      {split && !vm.running && !gain(0, 'left') && (
        <Caption className="m-0">
          Start audio to set each path's level and pan.
        </Caption>
      )}
      {compared && (inSplit || compared.together) ? (
        <PathTools {...compared.tools}>{actions}</PathTools>
      ) : (
        <div className="flex items-center gap-1 empty:hidden">{actions}</div>
      )}
      {!vm.running && vm.selected.kind === 'tone3000' && (
        <Caption className="m-0">
          The blocks and settings inside a TONE3000 preset need audio. Resume
          audio, or use Edit without playing in Library.
        </Caption>
      )}
      {why && <Caption className="m-0">{why}</Caption>}
      {removing && (
        <AdjustmentDialog
          title={`Remove Path ${removing.path + 1}`}
          onCancel={() => setRemoving(null)}
        >
          <p>
            Remove Path {removing.path + 1} and its {removing.effects}{' '}
            {removing.effects === 1 ? 'effect' : 'effects'}?
          </p>
          <ActionRow>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              disabled={waits}
              onClick={() => removePath(removing.split, removing.path)}
            >
              Remove
            </Button>
          </ActionRow>
        </AdjustmentDialog>
      )}
    </div>
  );
}
