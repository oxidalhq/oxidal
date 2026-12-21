// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Trash } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { ActionRow } from '@oxidal/design-system/components/form-layout';
import { Caption } from '@oxidal/design-system/components/text';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import { LedToggle } from '../../ChainView';
import type { IdStep } from '../../rigChain';
import {
  canRemoveSceneMixBlock,
  MAX_PATHS,
  routeAddBranch,
  routeAddPath,
  routeCopyBranch,
  routeDuplicate,
  routeRemoveBranch,
} from '../../rigRoute';
import { laneBlockId, rigBusy, rigEditBusy } from './mixedRigViewModel';
import { PathLevel } from './PathLevel';
import {
  pathBlocks as tone3000PathBlocks,
  rigLoadFor,
  useNodeBlocks,
} from './rigLoad';
import type { RigViewProps } from './useMixedRigSession';

/** Why the routing actions are unavailable for this block, or null. */
const SCENE_PATH =
  'Each scene is one path. Add or remove scenes with the scene pads.';
const SCENE_TONE =
  'A scene’s tone starts its path. Split here on an effect after it.';
const PATH_LIMIT = `A split holds up to ${MAX_PATHS} paths.`;
const NOT_EDITABLE = 'This preset’s routing cannot be edited here.';
const SERIAL = 'Split here to make this block one of two paths.';

/** Blocks on the path that holds `id`, nested splits included. */
function pathBlocks(route: IdStep[] | null, id: string): number | null {
  const count = (steps: IdStep[]): number =>
    steps.reduce(
      (n, s) =>
        n +
        (typeof s === 'string'
          ? 1
          : s.branches.reduce((m, b) => m + count(b), 0)),
      0,
    );
  const contains = (steps: IdStep[]): boolean =>
    steps.some(
      (s) =>
        s === id ||
        (typeof s !== 'string' && s.branches.some((b) => contains(b))),
    );
  const look = (steps: IdStep[]): number | null => {
    for (const s of steps) {
      if (typeof s === 'string') continue;
      for (const b of s.branches) {
        if (!contains(b)) continue;
        return look(b) ?? count(b);
      }
    }
    return null;
  };
  return route ? look(route) : null;
}

/**
 * Selected block panel: a header (name, type, On), an Arrange row, a Routing
 * row that exists for every block, then the block's controls (rendered by the
 * caller). One `busy` value disables every action while a change is in flight.
 * @see docs/interface.md
 */
/**
 * Delete or Backspace removes the selected block when nothing else is taking
 * the key: not in a field, a dialog or a menu.
 */
function DeleteKey({ onDelete }: { onDelete: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      if (event.defaultPrevented || event.repeat) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]',
        )
      )
        return;
      event.preventDefault();
      onDelete();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDelete]);
  return null;
}

export function SelectedBlockPanel({
  rig,
  vm,
  onRemoved,
}: RigViewProps & { onRemoved: () => void }) {
  const {
    command,
    editChain,
    matching,
    removeBlock,
    setCanvasChoice,
    setPathSides,
    shift,
    shiftPath,
  } = rig;
  const {
    editable,
    fullRoute,
    inLane,
    place,
    running,
    sceneCanvas,
    selected,
    selectedBranch,
    selectedInScene,
    selectedSpot,
    selectedView,
    state,
  } = vm;
  // While the rig is heavy, each path says how much of the load it carries.
  const nodeBlocks = useNodeBlocks(rig.matching);
  const [removing, setRemoving] = useState<{
    path: number;
    effects: number;
  } | null>(null);
  /** Remove asks first: one tap on a phone or E-paper never loses a block. */
  const [removingBlock, setRemovingBlock] = useState(false);
  // A rig that is not playing keeps its edit buttons but has no live on/off.
  const editsOnly = !running && vm.draft;
  if (
    !selectedView ||
    (editsOnly
      ? false
      : !running || !(selectedView.branch || selectedView.bypass))
  )
    return null;
  const busy = rigBusy(vm, rig);
  const editBusy = rigEditBusy(vm, rig);
  const id = selected!.id;
  const label = selectedView.label;
  /** The split nearest the block, and whether it is the scene lanes. */
  const owner = selectedSpot?.owners.at(-1);
  const sceneOwner = !!owner && owner.split === sceneCanvas?.split;
  const sceneTone = selectedInScene && sceneOwner && selectedSpot!.index === 0;
  const movable =
    editable && !sceneTone && ['lv2', 'tone3000'].includes(selected!.kind);
  const removable =
    movable ||
    (vm.sceneMixRouting &&
      matching &&
      canRemoveSceneMixBlock(matching.manifest, id));
  const kind = selectedView.branch
    ? 'Path'
    : selected!.kind === 'lv2'
      ? 'LV2'
      : selected!.kind === 'tone3000'
        ? 'TONE3000'
        : 'Mix';
  const routable = editable && !sceneTone;
  const inSplit = editable && !!owner && !sceneOwner;
  const full = inSplit && owner!.paths >= MAX_PATHS;
  const routeWhy = !editable
    ? NOT_EDITABLE
    : sceneTone
      ? SCENE_TONE
      : sceneOwner
        ? SCENE_PATH
        : !inSplit
          ? SERIAL
          : full
            ? PATH_LIMIT
            : '';
  const sides =
    inLane && inSplit && selectedBranch.paths > 0
      ? ['left', 'right'].map((side) =>
          state.control?.controls.find(
            (c) =>
              c.target.kind === 'merge' &&
              c.target.node === `${selectedBranch.merge}-${side}` &&
              c.target.port === selectedBranch.port,
          ),
        )
      : [];
  // Delete removes a whole block; with one of a preset's inner blocks selected
  // it leaves the key alone rather than removing the whole preset.
  const innerBlock =
    selected!.kind === 'tone3000' &&
    !!vm.selectedLaneTile &&
    vm.selectedLaneTile !== laneBlockId(id, 'global');
  const effects = pathBlocks(fullRoute, id) ?? 1;
  const heavy = rigLoadFor(
    [...nodeBlocks.values()].reduce((sum, blocks) => sum + blocks, 0),
    state.configured?.stream?.output?.period_frames,
  );
  const onPath =
    heavy && inSplit && owner
      ? tone3000PathBlocks(fullRoute, owner.split, owner.path, nodeBlocks)
      : 0;
  const share = onPath > 0 ? ` · ${onPath} of ${heavy!.blocks} blocks` : '';
  const why = 'selected-block-why';
  return (
    <div className="grid gap-3 py-2 empty:hidden" aria-label="Selected block">
      {(selected?.kind !== 'lv2' || selectedView.branch) && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 [&>button]:justify-self-end">
          {vm.editingScene && (
            <span className="col-span-full text-xs text-muted-foreground">
              Scene{' '}
              {(state.control?.scenes?.scenes.findIndex(
                (s) => s.id === vm.editingScene!.id,
              ) ?? 0) + 1}{' '}
              · {vm.editingScene.name} ›
            </span>
          )}
          <h3
            className="selected-block-title col-span-full m-0 min-w-0 truncate leading-tight"
            title={label}
          >
            {label}
          </h3>
          <span className="text-sm text-muted-foreground">{kind}</span>
          {editsOnly ? null : selectedView.branch ? (
            <LedToggle
              on={selectedView.branch.enabled}
              kind={selectedView.block.kind}
              state={selectedView.branch.partial ? 'Mixed' : undefined}
              label={`Toggle path ${selectedView.branch.name}`}
              disabled={busy}
              onToggle={() =>
                void command({
                  kind: 'branch',
                  command: {
                    session: state.control!.session,
                    expected_revision: state.control!.revision,
                    branch: selectedView.branch!.id,
                    enabled: !selectedView.branch!.enabled,
                  },
                })
              }
            />
          ) : (
            <LedToggle
              on={selectedView.bypass!.value !== 1}
              kind={selectedView.block.kind}
              label={`${label} on`}
              disabled={busy}
              onToggle={() =>
                void command({
                  kind: 'control',
                  command: {
                    session: state.control!.session,
                    expected_revision: state.control!.revision,
                    target: selectedView.bypass!.target,
                    value: selectedView.bypass!.value === 1 ? 0 : 1,
                  },
                })
              }
            />
          )}
        </div>
      )}
      {editsOnly && selected!.kind === 'tone3000' && (
        <Caption className="m-0">
          The blocks and settings inside a TONE3000 preset need audio. Resume
          audio, or use Edit without playing in Library.
        </Caption>
      )}
      {movable && (
        <ActionRow role="group" aria-label="Arrange">
          <Button
            variant="outline"
            aria-label={`Move ${label} left`}
            disabled={editBusy || place.first}
            onClick={() => void shift(id, -1)}
          >
            ◀ Move
          </Button>
          <Button
            variant="outline"
            aria-label={`Move ${label} right`}
            disabled={editBusy || place.last}
            onClick={() => void shift(id, 1)}
          >
            Move ▶
          </Button>
          {owner && (
            <>
              <Button
                variant="outline"
                aria-label={`Move ${label} to the path above`}
                disabled={editBusy || owner.path === 0}
                onClick={() => void shiftPath(id, -1)}
              >
                ▲ Path
              </Button>
              <Button
                variant="outline"
                aria-label={`Move ${label} to the path below`}
                disabled={editBusy || owner.path === owner.paths - 1}
                onClick={() => void shiftPath(id, 1)}
              >
                Path ▼
              </Button>
            </>
          )}
          <Button
            variant="outline"
            disabled={editBusy}
            onClick={() => setCanvasChoice({ kind: 'replace', id })}
          >
            Replace…
          </Button>
          <Button
            variant="outline"
            disabled={editBusy}
            onClick={() => void editChain((route) => routeDuplicate(route, id))}
          >
            Duplicate
          </Button>
        </ActionRow>
      )}
      {removable &&
        !editBusy &&
        !vm.protected &&
        !removingBlock &&
        !innerBlock && (
          <DeleteKey
            onDelete={() => {
              onRemoved();
              void rig.deleteBlock(id, label);
            }}
          />
        )}
      {removable && (
        <ActionRow>
          <Button
            variant="ghost"
            aria-label={`Remove ${label}`}
            aria-haspopup="dialog"
            disabled={editBusy}
            onClick={() => setRemovingBlock(true)}
          >
            <Trash aria-hidden="true" /> Remove
          </Button>
        </ActionRow>
      )}
      {inLane && (editable || !!(sides[0] && sides[1])) && (
        <div
          className="grid gap-2 pt-2"
          role="group"
          aria-label={`Routing for ${label}`}
        >
          <p className="m-0 text-xs font-semibold small-caps text-muted-foreground">
            {inSplit
              ? `Path ${owner!.path + 1} of ${owner!.paths}${share}`
              : sceneOwner
                ? `Scene ${owner!.path + 1} · ${sceneCanvas!.names[owner!.path] ?? ''}`
                : 'Serial'}
          </p>
          {sides[0] && sides[1] && (
            <PathLevel
              key={`${selectedBranch.merge}:${selectedBranch.port}:${sides[0].value}:${sides[1].value}`}
              id={`${selectedBranch.merge}:${selectedBranch.port}`}
              path={selectedBranch.port + 1}
              left={sides[0].value}
              right={sides[1].value}
              disabled={busy}
              onCommit={(left, right) =>
                setPathSides([
                  [sides[0]!.target, left],
                  [sides[1]!.target, right],
                ])
              }
            />
          )}
          {editable && (
            <ActionRow>
              <Button
                variant="outline"
                disabled={editBusy || !routable}
                aria-describedby={routable ? undefined : why}
                title={
                  selectedView.block.kind === 'cab'
                    ? 'Starts a dual cab: the empty path takes a second cab.'
                    : undefined
                }
                onClick={() =>
                  void editChain((route) => routeAddPath(route, id))
                }
              >
                Split here
              </Button>
              <Button
                variant="outline"
                disabled={editBusy || !inSplit || full}
                aria-describedby={inSplit && !full ? undefined : why}
                onClick={() =>
                  void editChain((route) => routeAddBranch(route, id))
                }
              >
                Add path
              </Button>
              <Button
                variant="outline"
                disabled={editBusy || !inSplit || full}
                aria-describedby={inSplit && !full ? undefined : why}
                onClick={() =>
                  void editChain((route) => routeCopyBranch(route, id))
                }
              >
                Copy path
              </Button>
              <Button
                variant="ghost"
                disabled={editBusy || !inSplit}
                aria-describedby={inSplit ? undefined : why}
                onClick={() => setRemoving({ path: owner!.path + 1, effects })}
              >
                Remove path
              </Button>
            </ActionRow>
          )}
          {routeWhy && (
            <Caption id={why} className="m-0">
              {routeWhy}
            </Caption>
          )}
        </div>
      )}
      {removingBlock && (
        <AdjustmentDialog
          title={`Remove ${label}`}
          onCancel={() => setRemovingBlock(false)}
        >
          <p>Remove {label} and its settings from this preset?</p>
          <ActionRow>
            <Button variant="outline" onClick={() => setRemovingBlock(false)}>
              Cancel
            </Button>
            <Button
              disabled={editBusy}
              onClick={() => {
                setRemovingBlock(false);
                onRemoved();
                void removeBlock(id);
              }}
            >
              Remove
            </Button>
          </ActionRow>
        </AdjustmentDialog>
      )}
      {removing && (
        <AdjustmentDialog
          title={`Remove Path ${removing.path}`}
          onCancel={() => setRemoving(null)}
        >
          <p>
            Remove Path {removing.path} and its {removing.effects}{' '}
            {removing.effects === 1 ? 'effect' : 'effects'}?
          </p>
          <ActionRow>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              disabled={editBusy}
              onClick={() => {
                setRemoving(null);
                void editChain((route) => routeRemoveBranch(route, id));
              }}
            >
              Remove
            </Button>
          </ActionRow>
        </AdjustmentDialog>
      )}
    </div>
  );
}
