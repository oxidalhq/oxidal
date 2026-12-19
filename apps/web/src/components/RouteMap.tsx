import { GitFork, GitMerge, Plus, PushPin } from '@phosphor-icons/react';
import { useLayoutEffect, useRef, useState } from 'react';

import type { ChainCanvasControl } from '@oxidal/design-system/lib/chain-canvas-control';
import { layoutGraph } from '@oxidal/design-system/lib/chain-graph';
import {
  focusGraph,
  type Offsets,
} from '@oxidal/design-system/lib/focus-graph';
import { useVerticalRig } from '@oxidal/design-system/lib/use-media';
import type { CanvasNoteData } from '@oxidal/design-system/widgets/canvas-note';
import { ChainCanvas } from '@oxidal/design-system/widgets/chain-canvas';
import { SilentBranchesToggle } from '@oxidal/design-system/widgets/silent-branches-toggle';
import { UnsavedBlock } from '@oxidal/design-system/widgets/unsaved-block';

import { focusCardWidth, focusFrame } from '../features/rig/focusFrame';
import { edgeKey, routeGraph } from '../features/rig/routeGraph';
import type { FocusMap } from '../features/rig/useFocusView';
import { routeSpot } from '../rigChain';
import { useCanvasBeat } from './media/useMetronome';
import type { RouteTreeProps } from './RouteTree';

/**
 * The chain drawn as a map you can pan and zoom, from the same route, tiles
 * and callbacks as the tree view. Where the tree puts a + in a gap, the map
 * puts one on the connection; a block dropped on a connection goes to the
 * same place in the route. E-paper keeps the numbered list. Given the chain
 * bar's `control`, the map leaves its own tools to the bar and fills the
 * chain area.
 * @see docs/interface.md
 */
export function RouteMap(
  props: RouteTreeProps & {
    /** The chain bar's control: the bar holds the map tools. */
    focus?: FocusMap;
    carriedZoom?: number;
    control?: ChainCanvasControl;
    /** Room kept clear at each side, for the edge lanes over the map. */
    insetSide?: number;
    /** Audio is running: the lines show the sound flowing. */
    flowing?: boolean;
    /** Notes drawn on the Focus map. */
    notes?: CanvasNoteData[];
    onNotes?: (notes: CanvasNoteData[]) => void;
  },
) {
  const beat = useCanvasBeat(!!props.flowing);
  const vertical = useVerticalRig();
  const f = props.focus;
  const [drag, setDrag] = useState<Offsets>();

  // Keep the source still during publication. A confirmed move starts at
  // its new slot, without carrying a manual offset into the next branch.
  const moved = useRef<{ id: string; blockId: string; from: string } | null>(
    null,
  );
  function slotOf(blockId: string) {
    const spot = routeSpot(props.route, blockId);
    return JSON.stringify([
      spot?.owners.map(({ split, path }) => [split, path]),
      spot?.index,
    ]);
  }
  useLayoutEffect(() => {
    const pending = moved.current;
    if (!pending || !f || props.disabled) return;
    moved.current = null;
    if (pending.from !== slotOf(pending.blockId)) {
      f.arrange((current) => {
        if (!current[pending.id]) return current;
        const next = { ...current };
        delete next[pending.id];
        return next;
      });
    }
  });

  const [expanded, setExpanded] = useState<boolean | null>(null);
  const open = expanded ?? !vertical;
  const model = routeGraph(props.route, props.tiles, {
    selected: props.selected,
    expanded: open,
    scenes: props.scenes,
    plain: props.plain,
    slots: !!props.onSlot,
    sharedEnds: props.sharedEnds,
  });
  const {
    graph,
    at,
    emptyPaths,
    inner,
    block,
    tile,
    lanes,
    silent,
    splits,
    foldable,
  } = model;
  const col = f ? layoutGraph(graph).col : null;
  const focus =
    f && col
      ? focusGraph(
          {
            ...graph,
            gap: lanes.length ? 100 : 80,
            cardSize: { width: focusCardWidth(f), height: 114 },
            nodes: graph.nodes.map((n) => ({ ...n, col: col[n.id]! })),
          },
          f.offsets,
          drag,
        )
      : null;
  const { insetTop, frame } = focusFrame(f);
  const canAdd =
    !props.disabled && !!(props.onGap || props.onAdd || props.onAddBefore);
  const canMove = !props.disabled && !!props.onMove;
  return (
    <div
      role="group"
      aria-label={props.label ?? 'Signal chain'}
      className={
        props.control
          ? 'flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2'
          : 'flex min-h-0 min-w-0 flex-1 flex-col gap-2'
      }
    >
      {foldable.length > 0 && (
        <SilentBranchesToggle
          className={f ? 'focus-branches' : undefined}
          names={foldable.map((f) => f.name)}
          expanded={open}
          onToggle={() => setExpanded(!open)}
        />
      )}
      <div
        className={
          props.control
            ? 'min-h-0 min-w-0 flex-1'
            : 'min-h-60 min-w-0 flex-1 max-lg:h-[clamp(15rem,42vh,26rem)] max-lg:flex-none'
        }
      >
        <ChainCanvas
          flowing={props.flowing}
          beat={beat}
          graph={focus?.graph ?? graph}
          freePan={!!f}
          notes={f ? props.notes : undefined}
          onNotes={f ? props.onNotes : undefined}
          noteRestAfter={8000}
          insetTop={insetTop}
          frame={
            frame && f
              ? {
                  ...frame,
                  fitRows: f.phone,
                  fitOnOpen:
                    props.carriedZoom === undefined &&
                    !f.phone &&
                    graph.nodes.length > 4,
                  zoom:
                    props.carriedZoom ??
                    (!f.phone && graph.nodes.length <= 4 ? 1 : undefined),
                  preserveZoom: props.carriedZoom !== undefined,
                }
              : undefined
          }
          onEndpoint={
            f ? (side) => f.show(side === 'in' ? 'input' : 'output') : undefined
          }
          onJunction={
            props.onJunction
              ? (id) => props.onJunction!(id.replace(/:(split|merge)$/, ''))
              : undefined
          }
          onPosition={
            f && focus
              ? (id, offset, phase) => {
                  const local = focus.relative(id, offset);
                  if (phase === 'move') {
                    setDrag({ [id]: local });
                  } else {
                    setDrag(undefined);
                    if (phase === 'end')
                      f.arrange({ ...f.offsets, [id]: local });
                  }
                }
              : undefined
          }
          nodeContent={
            f
              ? (n) => {
                  if (n.kind === 'slot') return undefined;
                  if (n.kind === 'cap') {
                    // An empty path is labelled, as in the Focus stories.
                    if (n.name === 'Dry')
                      return <small className="font-mono">Dry</small>;
                    const Icon = n.junction === 'split' ? GitFork : GitMerge;
                    return <Icon aria-label={n.name} size={28} />;
                  }
                  const t = tile.get(n.id);
                  if (!t) return undefined;
                  const pin = f.pins.findIndex((item) => item.id === n.id);
                  return (
                    <>
                      {t.cover ?? (
                        <>
                          <span className="flex w-full items-center justify-between gap-2">
                            <span className="focus-symbol" aria-hidden="true">
                              {t.face}
                            </span>
                            {pin >= 0 && (
                              <span
                                className="ml-auto inline-flex items-center gap-1 text-xs"
                                aria-label={'Pinned ' + (pin + 1)}
                              >
                                <PushPin weight="fill" />
                                {pin + 1}
                              </span>
                            )}
                            <small className="truncate font-mono uppercase">
                              {t.on ? t.caption : 'Bypass'}
                            </small>
                          </span>
                          <strong className="max-w-full truncate text-lg">
                            {t.label}
                          </strong>
                          <span className="max-w-full truncate font-mono text-xs">
                            {t.preview ?? (t.on ? '' : t.caption)}
                          </span>
                        </>
                      )}
                      {t.cover && pin >= 0 && (
                        <span className="absolute top-2 right-2 inline-flex items-center gap-1 text-xs">
                          <PushPin weight="fill" />
                          {pin + 1}
                        </span>
                      )}
                      {t.unsaved && <UnsavedBlock />}
                    </>
                  );
                }
              : undefined
          }
          selected={props.selected ?? null}
          onSelect={(id) => {
            if (!id) return f?.select(null);
            const t = tile.get(id);
            if (t?.empty) props.onSlot?.(id);
            else props.onSelect(id);
          }}
          disabled={props.disabled}
          onPlus={
            canAdd
              ? (edge) => {
                  const before = inner.get(edgeKey(edge));
                  if (before) return props.onAddBefore?.(before);
                  const where = at.get(edgeKey(edge));
                  if (!where) return;
                  if (emptyPaths.has(edgeKey(edge))) props.onAdd?.(where);
                  else props.onGap?.(where);
                }
              : undefined
          }
          card={(id) => {
            const t = tile.get(id);
            if (!t || t.empty) return undefined;
            return {
              caption: t.caption,
              preview: t.preview,
              kind: t.kind,
              on: t.on,
              load: t.load,
            };
          }}
          plusAlways={(edge) => !!f || emptyPaths.has(edgeKey(edge))}
          plusAllowed={(edge) => {
            if (inner.has(edgeKey(edge))) return !!props.onAddBefore;
            const where = at.get(edgeKey(edge));
            if (!where || props.gaps?.(where) === false) return false;
            return emptyPaths.has(edgeKey(edge))
              ? !!props.onAdd
              : !!props.onGap;
          }}
          plusDropKey={
            f
              ? (edge) => {
                  const key = edgeKey(edge);
                  return inner.has(key)
                    ? undefined
                    : JSON.stringify(at.get(key));
                }
              : undefined
          }
          plusLabel={(edge) => {
            const before = inner.get(edgeKey(edge));
            if (before)
              return `Add a block before ${tile.get(before)?.label ?? 'this block'}`;
            const where = at.get(edgeKey(edge));
            const path = (where?.path ?? 0) + 1;
            const of =
              where?.split && splits.length > 1
                ? ` of split ${splits.indexOf(where.split) + 1}`
                : '';
            if (emptyPaths.has(edgeKey(edge)))
              return `Add effect to path ${path}${of}`;
            return where?.split
              ? `Add or split on path ${path}${of} at position ${where.index + 1}`
              : `Add or split at position ${(where?.index ?? 0) + 1}`;
          }}
          onMove={
            canMove
              ? (id, edge) => {
                  const blockId = block.get(id);
                  const where = at.get(edgeKey(edge));
                  if (blockId && where && (props.gaps?.(where) ?? true)) {
                    if (f?.offsets[id])
                      moved.current = { id, blockId, from: slotOf(blockId) };
                    props.onMove!(blockId, where);
                  }
                }
              : undefined
          }
          movable={(id) => props.movable?.(block.get(id) ?? '') ?? false}
          onKeyMove={
            props.onKey
              ? (id, key) => {
                  const blockId = block.get(id);
                  if (blockId) props.onKey!(blockId, key);
                }
              : undefined
          }
          tint={(id) => tile.get(id)?.tint}
          tintWires={!!f}
          off={(id) => {
            const t = tile.get(id);
            return (t?.on === false && !t.empty) || silent.has(id);
          }}
          face={(id) =>
            tile.get(id)?.empty ? (
              <Plus
                className="size-6 text-muted-foreground"
                aria-hidden="true"
              />
            ) : (
              tile.get(id)?.face
            )
          }
          laneLabel={(lane) => lanes[lane] ?? `Path ${lane + 1}`}
          toolbarExtra={props.toolbarExtra}
          toolbar={props.control ? 'none' : 'float'}
          control={props.control}
          insetSide={props.insetSide}
          readOnlyNote="Select a block to edit it. Drag to pan, pinch or ⌘-scroll to zoom."
        />
      </div>
    </div>
  );
}
