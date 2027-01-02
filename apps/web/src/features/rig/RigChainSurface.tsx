// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { ActionRow } from '@oxidal/design-system/components/form-layout';
import { Caption } from '@oxidal/design-system/components/text';
import { readingSummary } from '@oxidal/design-system/lib/block-readings';
import type { ChainCanvasControl } from '@oxidal/design-system/lib/chain-canvas-control';
import { matched } from '@oxidal/design-system/lib/drive';
import { gearCard } from '@oxidal/design-system/lib/gear';
import { namSizeLabel } from '@oxidal/design-system/lib/nam-size';
import { oxidalEffectId } from '@oxidal/design-system/lib/oxidal-art';
import { sceneColour } from '@oxidal/design-system/lib/scene-colours';
import { useVerticalRig } from '@oxidal/design-system/lib/use-media';
import type { CanvasNoteData } from '@oxidal/design-system/widgets/canvas-note';
import { PanZoom } from '@oxidal/design-system/widgets/pan-zoom';

import { toneCardImage } from '../../api';
import { RouteMap } from '../../components/RouteMap';
import {
  type MoveKey,
  RouteTree,
  type RouteTreeProps,
} from '../../components/RouteTree';
import { useEpaper } from '../../components/RouteTree.display';
import { levelLabel } from '../../lib/panLabel';
import { isOxidalEffect } from '../../lv2Source';
import { useTempo } from '../../resourceContext';
import { routeSpot, silentBlocks } from '../../rigChain';
import { canRemoveSceneMixBlock, pathMix, type RouteAt } from '../../rigRoute';
import { blockNamSize } from './blockNamSize';
import { captureDrive } from './captureDrive';
import { useChainView } from './chainView';
import { focusCardWidth, focusFrame } from './focusFrame';
import { focusSlotAtEnd } from './focusSlotAtEnd';
import { laneBlockId, rigLocked } from './mixedRigViewModel';
import {
  expandNativeLanes,
  NATIVE_STEREO,
  nativeLaneOf,
} from './nativeRouteDrawing';
import { RigChainSurfaceChooser } from './RigChainSurfaceChooser';
import type { FocusMap, FocusView } from './useFocusView';
import {
  captureReadings,
  effectControls,
  effectKnobs,
  effectReadings,
  useLv2Catalog,
} from './useLv2Controls';
import type { RigViewProps } from './useMixedRigSession';

const KIND_LABEL = {
  amp: 'Amp',
  cab: 'Cabinet',
  pedal: 'Pedal',
  time: 'Delay · Reverb',
  mod: 'Modulation',
  lv2: 'Effect',
  other: 'Effect',
} as const;

type SurfaceProps = RigViewProps & {
  /** Notes on the Focus map, and how to change them; absent off the map. */
  notes?: CanvasNoteData[];
  onNotes?: (notes: CanvasNoteData[]) => void;
  changedBlocks?: Set<string>;
  focus?: FocusView;
  view?: 'map' | 'tree';
  onView?: (view: 'map' | 'tree') => void;
  /** The chain bar's control for the map. */
  control?: ChainCanvasControl;
  /** Room the map keeps clear at each side, for the edge lanes. */
  insetSide?: number;
};

/**
 * The chain: one renderer (RouteTree) for every preset shape — a straight
 * chain, a routing tree with nested splits, and scene lanes with effects ahead
 * of, inside and after them — and the split row with each split's path
 * levels. A shape the route editor cannot read is drawn folded into paths and
 * cannot be rearranged. Every drag has a key and a button path. In the Rig's
 * work area the chain bar holds Map or Tree and the map's tools (`view`,
 * `control`); without them the map keeps its own floating tools.
 * @see docs/interface.md
 */
export function RigChainSurface(props: SurfaceProps) {
  // While a new preset loads, the map before it stays, faded and out of reach,
  // instead of an empty canvas. The loading note over it says what is coming.
  const [drawn, keep] = useState<SurfaceProps | null>(null);
  const { focus, rig, vm } = props;
  const loading =
    !!focus &&
    !rig.documentError &&
    (vm.performSwitching || (!vm.canvasRoute && !!focus.pending));
  if (vm.canvasRoute && !loading && drawn !== props) keep(props);
  return loading && drawn ? (
    <ChainSurface {...drawn} leaving />
  ) : (
    <ChainSurface {...props} />
  );
}

function ChainSurface({
  leaving = false,
  changedBlocks,
  rig,
  vm,
  focus,
  notes,
  onNotes,
  view: viewIn,
  onView,
  control,
  insetSide,
}: SurfaceProps & {
  /** The next preset is loading: show this one faded, and take no presses. */
  leaving?: boolean;
}) {
  const tempo = useTempo();
  const {
    command,
    deleteBlock,
    dropBlock,
    selectLaneTile,
    setCanvasChoice,
    setLaneSlot,
    setRoutingSplit,
    shift,
    shiftPath,
  } = rig;
  const {
    canvasRoute,
    describeNode,
    editable,
    sceneMixRouting,
    fullRoute,
    laneTarget,
    nativeSwitch,
    nativeTiles,
    nodes,
    running,
    draft,
    sceneCanvas,
    selected,
    selectedLaneTile,
  } = vm;
  // Classic on e-paper draws the chain as a list; Focus keeps its canvas,
  // and e-paper's stylesheet already removes its motion.
  const epaper = useEpaper() && !focus;
  const plugins = useLv2Catalog({ rig, vm });
  // The chain graph (map) is how the chain is drawn; the tree is second.
  const [ownView, setOwnView] = useChainView();
  const vertical = useVerticalRig();
  const view = viewIn ?? ownView;
  const setView = onView ?? setOwnView;
  const locked = rigLocked(rig) || !!focus?.pending;
  if (!canvasRoute) return <RigChainSurfaceChooser rig={rig} vm={vm} />;
  // Protect locks editing: no + points, moves or removals, as in the design
  // system's Focus rig. Selecting a block to see it still works.
  const editing = editable && !!fullRoute && !vm.protected;
  /** Blocks go anywhere but ahead of a scene's tone. */
  const gaps = (at: RouteAt) =>
    !sceneCanvas || at.split !== sceneCanvas.split || at.index > 0;
  const canReorderSceneMix = !!focus && sceneMixRouting && !vm.protected;
  const canReorder = editing || canReorderSceneMix;
  const movable = (id: string) =>
    nodes.find((n) => n.id === id)?.kind === 'lv2' &&
    (!canReorderSceneMix ||
      (!!rig.matching && canRemoveSceneMixBlock(rig.matching.manifest, id)));
  /** The control that switches a tile in and out, as its panel does. */
  const switchOf = (tile: string) => {
    const at = laneTarget(tile);
    const n = at && nodes.find((node) => node.id === at.node);
    if (!n) return undefined;
    // A path that a scene opens and closes is switched from its panel.
    const { branch, power } = describeNode(n);
    if (branch) return undefined;
    return (at.block && nativeSwitch(at.node, at.block)) || power;
  };
  const hover: RouteTreeProps['hover'] = focus && {
    can: (drawnId, tile) => {
      const { id, lane } = nativeLaneOf(drawnId);
      const spot = routeSpot(fullRoute, id);
      const sceneTone =
        !!sceneCanvas &&
        spot?.owners.at(-1)?.split === sceneCanvas.split &&
        spot.index === 0;
      return {
        toggle: running && !vm.protected && !!switchOf(tile),
        remove:
          canReorder &&
          canEdit &&
          !lane &&
          !sceneTone &&
          // Effects only: one block of a TONE3000 preset must not take the
          // whole preset with it.
          movable(id),
      };
    },
    toggle: (tile) => {
      const control = vm.state.control;
      const target = switchOf(tile);
      if (!control || !target) return;
      void command({
        kind: 'control',
        command: {
          session: control.session,
          expected_revision: control.revision,
          target: target.target,
          value:
            target.value === target.minimum ? target.maximum : target.minimum,
        },
      });
    },
    remove: (id, label) => void deleteBlock(id, label),
  };
  /** Alt+arrow keys: the keyboard path for every drag. Left and right step
   * through splits (next to a scene's tone, out ahead of the scenes); up and
   * down change path. */
  const onKey = (id: string, key: MoveKey) => {
    const spot = routeSpot(fullRoute, id);
    if (!spot) return;
    const owner = spot.owners.at(-1);
    if (canReorderSceneMix) {
      if (
        !movable(id) ||
        (key === 'left' && spot.index === 0) ||
        (key === 'right' && spot.index === spot.length - 1)
      )
        return;
      if (key === 'left' || key === 'right') {
        dropBlock(id, {
          split: owner?.split ?? null,
          path: owner?.path ?? 0,
          index: spot.index + (key === 'left' ? -1 : 2),
        });
      }
      return;
    }
    if (key === 'left' || key === 'right') {
      const step = key === 'left' ? -1 : 1;
      const top = !owner;
      if (step < 0 && top && spot.index === 0) return;
      if (step > 0 && top && spot.index === spot.length - 1) return;
      void shift(id, step);
      return;
    }
    const step = key === 'up' ? -1 : 1;
    if (!owner || owner.path + step < 0 || owner.path + step >= owner.paths)
      return;
    void shiftPath(id, step);
  };
  const canInsert = editing || (sceneMixRouting && !vm.protected);
  // A stopped or failed rig keeps its chain editable: edits become its draft.
  const canEdit = running || draft;
  const open = canInsert && canEdit && !locked;
  const sceneIndex =
    vm.state.control?.scenes?.scenes.findIndex(
      (s) => s.id === vm.state.control?.scene,
    ) ?? -1;
  const colour = sceneIndex >= 0 ? sceneColour(sceneIndex) : undefined;
  const map = view === 'map' && !epaper;
  // A stereo TONE3000 chain draws as its two lanes, Left and Right, as the
  // TONE3000-only Rig draws it; the split is for drawing only. A routed
  // chain also draws the blocks it shares before the split and after the
  // merge on the main line, in signal order.
  const routed = new Map<
    string,
    { head: boolean; right: boolean; tail: boolean }
  >();
  for (const n of nodes) {
    if (n.kind !== 'tone3000') continue;
    const lanes = new Set(nativeTiles(n).map((t) => t.stereoLane));
    if (lanes.has('right') || lanes.has('head') || lanes.has('tail'))
      routed.set(n.id, {
        head: lanes.has('head'),
        right: lanes.has('right'),
        tail: lanes.has('tail'),
      });
  }
  const stereo = routed;
  const { drawn: expandedRoute, toRoute } = expandNativeLanes(
    canvasRoute,
    routed,
  );
  // One + at a shared boundary. A NAM or IR can still go inside the
  // preceding chain or start a new block. Effects always use the route.
  const ends = new Map<
    string,
    NonNullable<ReturnType<typeof focusSlotAtEnd>>
  >();
  if (focus && canInsert) {
    for (const n of nodes) {
      if (n.kind !== 'tone3000' || stereo.has(n.id)) continue;
      const end = focusSlotAtEnd(canvasRoute, n.id, nativeTiles(n));
      if (end && gaps(end.at)) ends.set(n.id, end);
    }
  }
  const openGap = (at: RouteAt) => {
    for (const { at: pos, tile, after } of ends.values()) {
      if (
        pos.split !== at.split ||
        pos.path !== at.path ||
        pos.index !== at.index
      )
        continue;
      const target = laneTarget(tile);
      if (target?.block) {
        setCanvasChoice({
          kind: 'gap',
          at,
          inside: {
            node: target.node,
            target: target.block,
            after,
            opening: vm.state,
          },
        });
        return;
      }
    }
    setCanvasChoice({ kind: 'gap', at });
  };
  const drawnRoute = expandedRoute;
  const inStereo = (at: RouteAt) => !!at.split?.endsWith(NATIVE_STEREO);
  // Only Classic phones and the E-paper list need a scrolling tree.
  const drawn = map || (!!control && !epaper && (!!focus || !vertical));
  // Path levels say what is silent. Scenes that open a send into each path are
  // read from their lanes instead.
  const quiet = silentBlocks(canvasRoute ?? [], vm.sceneCanvas);
  const inLanes = (dim: boolean) =>
    new Set(
      vm.effectLanes
        .filter((lane) => !!lane.dim === dim)
        .flatMap((lane) => lane.blocks.map((b) => b.id)),
    );
  const closed = inLanes(true);
  const opened = inLanes(false);
  const isQuiet = (node: string, tile: string) =>
    quiet.has(node) || (closed.has(tile) && !opened.has(tile));
  return (
    <>
      <div
        inert={leaving}
        data-leaving={leaving || undefined}
        className={
          control
            ? // In the work area a tall tree or list scrolls inside the chain's room.
              `relative flex h-full min-h-0 min-w-0 flex-col gap-1 ${drawn ? '' : 'overflow-y-auto overscroll-contain px-page pt-2 pb-3'}`
            : 'relative flex min-h-0 min-w-0 flex-1 flex-col gap-1'
        }
        // The tree keeps clear of the edge lanes, as the map does.
        style={{
          ...(colour && { ['--scene-wire' as string]: colour }),
          ...(control && !drawn && focus
            ? { paddingBlock: '6rem' }
            : control && !drawn && insetSide
              ? { paddingLeft: insetSide, paddingRight: insetSide }
              : {}),
        }}
      >
        <ChainDrawing
          key={focus?.scope}
          focus={focus}
          map={map}
          control={control}
          insetSide={insetSide}
          flowing={running}
          notes={notes}
          onNotes={onNotes}
          toolbarExtra={
            epaper || control ? undefined : (
              <div
                role="group"
                aria-label="Chain view"
                className="flex gap-0.5"
              >
                {(['map', 'tree'] as const).map((v) => (
                  <Button
                    key={v}
                    size="sm"
                    variant={view === v ? 'secondary' : 'ghost'}
                    aria-pressed={view === v}
                    onClick={() => setView(v)}
                  >
                    {v === 'tree' ? 'Tree' : 'Map'}
                  </Button>
                ))}
              </div>
            )
          }
          route={drawnRoute}
          sharedEnds={ends}
          // E-paper edits a chain as a list with buttons; a drawing that
          // cannot be rearranged has nothing to press but its blocks.
          list={epaper && editing}
          plain={!fullRoute}
          scenes={sceneCanvas}
          tiles={(drawnId) => {
            // One lane of a stereo or routed TONE3000 chain: its blocks only.
            const { id, lane } = nativeLaneOf(drawnId);
            const n = nodes.find((node) => node.id === id);
            if (!n) return [];
            // A TONE3000 block draws its own blocks once they are known.
            const inner = n.kind === 'tone3000' ? nativeTiles(n) : [];
            const end = ends.get(id);
            const tiles = end
              ? inner.slice(0, end.count)
              : (inner.length
                  ? inner
                  : [{ ...describeNode(n).block, id: laneBlockId(n.id, '') }]
                ).filter(
                  (t) => !lane || ('stereoLane' in t && t.stereoLane === lane),
                );
            // Map and tree show each block as the same card, its type and
            // main values; they differ only in how the lines are drawn.
            const card = !epaper;
            const host = rig.matching?.manifest.oxidal;
            const pedal =
              card && n.kind === 'lv2'
                ? host?.lv2.find((p) => p.id === n.instance)
                : undefined;
            const uri = pedal?.pluginUri;
            const fx = uri
              ? effectControls(
                  plugins,
                  uri,
                  n.id,
                  vm.state.control?.controls ?? [],
                  tempo,
                )
              : undefined;
            const readings =
              fx &&
              effectReadings(
                n.id,
                fx,
                [...vm.sceneList, ...vm.addedScenes],
                pedal?.controls,
                rig.sceneUpdates?.session === vm.state.control?.session
                  ? rig.sceneUpdates?.controls
                  : undefined,
                colour,
              );
            const settings =
              focus && n.kind === 'tone3000'
                ? vm.state.control?.authoring?.find((row) => row.node === n.id)
                    ?.status.settings
                : undefined;
            return tiles.map((b) => {
              const size =
                settings && blockNamSize(settings, laneTarget(b.id)?.block);
              const namSize = size && namSizeLabel(size.value, size.display);
              const tone = card ? focus?.toneFor(b.id) : undefined;
              const block = laneTarget(b.id)?.block;
              const drive =
                focus && n.kind === 'tone3000'
                  ? captureDrive(vm.state.control, n.id, block)
                  : undefined;
              const shown =
                readings ??
                (focus && block
                  ? captureReadings(
                      n.id,
                      block,
                      vm.state.control?.controls ?? [],
                      [...vm.sceneList, ...vm.addedScenes],
                      rig.sceneUpdates?.session === vm.state.control?.session
                        ? rig.sceneUpdates?.native_controls
                        : undefined,
                      colour,
                    )
                  : undefined);
              return {
                ...b,
                unsaved:
                  changedBlocks?.has(b.id) ||
                  changedBlocks?.has(laneBlockId(id, '')),
                matched: !!drive && matched(drive),
                photo: tone != null ? toneCardImage(tone) : undefined,
                brand:
                  n.kind === 'tone3000'
                    ? tone != null
                      ? 'tone3000'
                      : undefined
                    : uri && isOxidalEffect(uri)
                      ? 'oxidal'
                      : 'lv2',
                type: b.type ?? fx?.category,
                art:
                  uri && isOxidalEffect(uri) ? oxidalEffectId(uri) : undefined,
                detail: namSize
                  ? 'NAM · ' + namSize
                  : uri && isOxidalEffect(uri)
                    ? 'Oxidal'
                    : (fx?.plugin?.author ?? undefined),
                ...(card
                  ? {
                      caption: b.caption ?? fx?.category ?? KIND_LABEL[b.kind],
                      readings: shown,
                      knobs: fx && effectKnobs(fx),
                      preview:
                        [
                          namSize && 'NAM · ' + namSize,
                          shown?.length && readingSummary(shown),
                        ]
                          .filter(Boolean)
                          .join(' · ') || undefined,
                    }
                  : {}),
                tint: b.on && !isQuiet(n.id, b.id) ? colour : undefined,
                heard: isQuiet(n.id, b.id) ? false : colour ? true : undefined,
              };
            });
          }}
          selected={
            selectedLaneTile ??
            (selected ? laneBlockId(selected.id, '') : undefined)
          }
          onSelect={focus?.select ?? selectLaneTile}
          // A split or merge opens its paths: levels, Add path, Copy path
          // and Remove path, where a player looks for them.
          onJunction={canEdit ? setRoutingSplit : undefined}
          onSlot={(tile) => {
            const at = laneTarget(tile);
            if (at?.block) setLaneSlot({ node: at.node, target: at.block });
          }}
          gaps={
            canInsert
              ? (at) => {
                  const route = toRoute(at);
                  return !!route && !inStereo(at) && gaps(route);
                }
              : undefined
          }
          onGap={
            open
              ? (at) => {
                  const route = toRoute(at);
                  if (route) openGap(route);
                }
              : undefined
          }
          onAdd={
            open
              ? (at) => {
                  const route = toRoute(at);
                  if (route) openGap(route);
                }
              : undefined
          }
          movable={
            canReorder && canEdit
              ? (id) => !nativeLaneOf(id).lane && movable(id)
              : undefined
          }
          onMove={
            canReorder && canEdit
              ? (id, at) => {
                  const route = toRoute(at);
                  if (route && !inStereo(at)) dropBlock(id, route);
                }
              : undefined
          }
          onAddBefore={
            canEdit && !locked && !vm.protected
              ? (tile) => void rig.addBefore(tile)
              : undefined
          }
          onKey={canReorder && canEdit ? onKey : undefined}
          hover={hover}
          disabled={locked}
        />
        {!drawn && canEdit && (
          <Caption>
            {!canInsert
              ? 'Select a block to edit it. This preset’s routing is shown here but cannot be rearranged.'
              : !selected
                ? 'Select a block to edit it. Tap + between blocks to add an effect or split the chain there.'
                : epaper
                  ? 'Select a block, then use Move and Path to move it.'
                  : editing
                    ? 'Tap + to add an effect or split there. Drag a block to move it, within or across paths, or press Alt and an arrow key.'
                    : 'Tap + on a connection to add a block or a parallel path.'}
          </Caption>
        )}
      </div>
      {!focus && <SplitControls rig={rig} vm={vm} />}
      <RigChainSurfaceChooser rig={rig} vm={vm} />
    </>
  );
}

/**
 * The map, or the tree (also E-paper's list), from the same props. With the
 * chain bar's control the tree pans, zooms and centres as the map does; a
 * phone's tree stays in the page's own scrolling.
 */
export function ChainDrawing({
  focus,
  map,
  control,
  insetSide,
  flowing,
  notes,
  onNotes,
  ...props
}: RouteTreeProps & {
  notes?: CanvasNoteData[];
  onNotes?: (notes: CanvasNoteData[]) => void;
  focus?: FocusMap;
  map: boolean;
  control?: ChainCanvasControl;
  insetSide?: number;
  /** Audio is running: the map's lines show the sound flowing. */
  flowing?: boolean;
}) {
  const vertical = useVerticalRig() && !focus;
  // A new preset draws a new map. Beside a phone, whose map opens at reading
  // size, it keeps the zoom the player had with the preset before.
  const [framing, setFraming] = useState<{ map: boolean; zoom?: number }>({
    map,
    zoom: focus && !focus.phone && control?.opened ? control.zoom : undefined,
  });
  if (framing.map !== map) {
    setFraming({ map, zoom: focus ? control?.zoom : undefined });
  }
  const { frame, insetTop } = focusFrame(focus);
  if (map)
    return (
      <RouteMap
        focus={focus}
        notes={notes}
        onNotes={onNotes}
        carriedZoom={framing.zoom}
        {...props}
        control={control}
        insetSide={insetSide}
        flowing={flowing}
      />
    );
  if (!control || props.list)
    return (
      <RouteTree
        {...props}
        onEndpoint={focus?.show}
        pins={focus?.pins}
        flowing={flowing}
      />
    );
  return (
    <PanZoom
      control={control}
      selected={props.selected}
      insetSide={insetSide}
      frame={frame && { ...frame, zoom: framing.zoom }}
      insetTop={insetTop}
      freePan={!!focus}
      still={vertical}
      className={vertical ? 'px-page pt-2 pb-3' : undefined}
    >
      <div
        className="p-4"
        style={
          focus
            ? {
                ['--rf-card-width' as string]: focusCardWidth(focus) + 'px',
                ['--rf-gear-scale' as string]: gearCard(focus.phone).scale,
              }
            : undefined
        }
      >
        <RouteTree
          {...props}
          onEndpoint={focus?.show}
          pins={focus?.pins}
          flowing={flowing}
        />
      </div>
    </PanZoom>
  );
}

export function SplitControls({ rig, vm }: RigViewProps) {
  const { setRoutingSplit } = rig;
  const { running, routeSplits } = vm;
  return (
    <>
      {running && routeSplits.length > 0 && (
        <ActionRow role="group" aria-label="Splits">
          {routeSplits.map((split, index) => (
            <Button
              key={split.split}
              variant="ghost"
              aria-label={`Split ${index + 1} · ${split.branches.length} paths: path levels`}
              onClick={() => setRoutingSplit(split.split)}
            >
              ◆ {routeSplits.length > 1 ? `Split ${index + 1}: ` : ''}
              {split.branches
                .map((_, path) => {
                  const mix = pathMix(
                    split.gains[path] ?? 1,
                    split.rightGains?.[path],
                  );
                  const pan =
                    mix.pan === 0
                      ? 'C'
                      : `${mix.pan < 0 ? 'L' : 'R'} ${Math.round(Math.abs(mix.pan) * 100)}`;
                  return `Path ${path + 1} ${levelLabel(mix.level)} ${pan}`;
                })
                .join(' · ')}{' '}
              ›
            </Button>
          ))}
        </ActionRow>
      )}
    </>
  );
}
