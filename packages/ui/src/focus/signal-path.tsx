import { GitFork, GitMerge, PushPin } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';

import { glyphForBlock } from '../lib/block-glyphs';
import type { ChainCanvasControl } from '../lib/chain-canvas-control';
import type { GraphEdge } from '../lib/chain-graph';
import { focusGraph, type Offsets } from '../lib/focus-graph';
import { moveStep } from '../lib/route';
import { edgeKey, type RouteAt, routeGraph } from '../lib/route-graph';
import { sceneColour } from '../lib/scene-colours';
import { ToneBlock } from '../widgets/capture-cover';
import { ChainCanvas } from '../widgets/chain-canvas';
import { UnsavedBlock } from '../widgets/unsaved-block';
import { GearIdentity } from './gear-identity';
import { moveTarget } from './path-edit';
import {
  type Block,
  blockSummary,
  nameOf,
  type Rig,
  sizeLabel,
} from './rig-model';
import type { Route } from './session-model';

export type { Offsets } from '../lib/focus-graph';
export function SignalPath({
  route,
  rig,
  selected,
  sceneIndex = -1,
  select,
  pins,
  canvas,
  frame,
  insetTop,
  locked,
  muted,
  add,
  move,
  levels,
  remove,
  offsets,
  position,
  inspect,
}: {
  route: Route;
  rig: Rig;
  selected: string | null;
  sceneIndex?: number;
  select: (id: string | null) => void;
  pins: string[];
  canvas: ChainCanvasControl;
  frame: {
    right: number;
    bottom: number;
    side: number;
    zoom?: number;
    cardSize?: { width: number; height: number };
  };
  insetTop: number;
  locked: boolean;
  muted: boolean;
  add: (at: RouteAt) => void;
  levels: (side: 'in' | 'out') => void;
  move: (id: string, at: RouteAt) => void;
  remove: (id: string) => void;
  offsets: Offsets;
  position: (id: string, offset: Offsets[string]) => void;
  inspect: string | null;
}) {
  const [drag, setDrag] = useState<Offsets>();
  const [preview, previewMove] = useState<Route | null>(null);
  // Pointer hit testing stays on the original layout until release. Preview
  // the actual edited route, including dry branches, without writing history.
  const mapped = useMemo(
    () => routeGraph(preview ?? route, glyphForBlock, true),
    [preview, route],
  );
  const { graph, relative } = focusGraph(
    {
      ...mapped.graph,
      cardSize: frame.cardSize,
      gap: mapped.lanes.length ? 100 : 80,
    },
    offsets,
    drag,
  );
  const blocks = new Map(rig.map((b) => [b.id, b]));
  function at(edge: GraphEdge) {
    return mapped.at.get(edgeKey(edge))!;
  }
  return (
    <nav
      aria-label="Signal path"
      className="rf-path"
      onKeyDown={(e) => {
        if (locked || !['Backspace', 'Delete'].includes(e.key)) return;
        const id =
          (e.target as HTMLElement).closest<HTMLElement>('[data-block]')
            ?.dataset.block ?? selected;
        if (!id) return;
        e.preventDefault();
        remove(id);
      }}
    >
      <ChainCanvas
        graph={graph}
        selected={selected}
        control={canvas}
        toolbar="none"
        freePan
        frame={frame}
        insetSide={frame.side}
        insetTop={insetTop}
        disabled={locked}
        flowing={!muted}
        off={(id) => blocks.get(id)?.enabled === false}
        tintWires
        tint={(id) =>
          sceneIndex >= 0 && blocks.get(id)?.enabled
            ? sceneColour(sceneIndex)
            : undefined
        }
        plusAlways={() => true}
        plusAllowed={([from]) => !from.includes(':dry:')}
        onSelect={select}
        onPlus={(edge) => add(at(edge))}
        laneLabel={(i) => mapped.lanes[i] ?? 'Path ' + (i + 1)}
        onEndpoint={levels}
        onMove={(id, edge) => move(id, at(edge))}
        onPosition={(id, offset, phase, edge) => {
          const local = relative(id, offset);
          const dest = edge && at(edge);
          previewMove(dest ? moveStep(route, id, dest.path, dest.index) : null);
          setDrag(
            phase === 'move'
              ? { [id]: dest ? { x: 0, y: 0 } : local }
              : undefined,
          );
          if (phase === 'end') position(id, local);
        }}
        onKeyMove={(id, dir) => {
          const target = moveTarget(route, id, dir);
          if (target) move(id, target);
        }}
        card={(id) => ({ on: blocks.get(id)?.enabled })}
        nodeContent={(n) => {
          const b = blocks.get(n.id);
          if (!b) {
            if (n.name === 'Dry')
              return <small className="font-mono">Dry</small>;
            const Icon = n.junction === 'split' ? GitFork : GitMerge;
            return <Icon size={29} aria-label={n.name} />;
          }
          return <BlockFace block={b} pins={pins} inspect={inspect} />;
        }}
      />
    </nav>
  );
}

export function BlockFace({
  block: b,
  pins,
  inspect,
}: {
  block: Block;
  pins: string[];
  inspect: string | null;
}) {
  const pin = pins.indexOf(b.id);
  const tone = b.gear.tone;
  if (tone)
    return (
      <>
        {b.unsaved && <UnsavedBlock />}
        {pin >= 0 && (
          <span className="absolute top-2 right-2 inline-flex items-center gap-1 text-xs">
            <PushPin weight="fill" aria-label="Pinned" />
            {pin + 1}
          </span>
        )}
        <ToneBlock
          label={nameOf(b)}
          src={tone.image}
          fallback={<b.slot.icon />}
          enabled={b.enabled}
          namSize={b.namSize === undefined ? undefined : sizeLabel(b.namSize)}
          format={[tone.gear, tone.format ?? b.slot.type]
            .filter(Boolean)
            .join(' · ')}
          by={
            tone.creator.username
              ? '@' + tone.creator.username
              : tone.creator.name
          }
        />
      </>
    );
  return (
    <>
      {b.unsaved && <UnsavedBlock />}

      <span
        className="flex w-full items-center justify-between"
        data-preview={b.preview ? true : undefined}
        data-linked={inspect === b.id}
        data-bypassed={!b.enabled}
      >
        <b.slot.icon className="size-6!" />
        {pin >= 0 && (
          <span className="mr-2 ml-auto inline-flex items-center gap-1">
            <PushPin weight="fill" aria-label="Pinned" />
            {pin + 1}
          </span>
        )}
        <small>{b.enabled ? b.slot.type : 'Bypass'}</small>
      </span>

      <GearIdentity gear={{ ...b.gear, name: nameOf(b) }} compact />
      <span aria-hidden="true" className="rf-block-summary">
        {b.preview ?? blockSummary(b)}
      </span>
    </>
  );
}
