// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { GitFork, GitMerge } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';

import { glyphForBlock } from '../lib/block-glyphs';
import type { ChainCanvasControl } from '../lib/chain-canvas-control';
import type { GraphEdge } from '../lib/chain-graph';
import { focusGraph, type Offsets } from '../lib/focus-graph';
import { blockGear, gearHalf, gearNameRoom } from '../lib/gear';
import { oxidalEffectId } from '../lib/oxidal-art';
import { BUNDLED_EFFECTS, OXIDAL_EFFECTS } from '../lib/oxidal-effects';
import { edgeKey, type RouteAt, routeGraph } from '../lib/route-graph';
import { sceneColour } from '../lib/scene-colours';
import type { CanvasNoteData } from '../widgets/canvas-note';
import { ChainCanvas } from '../widgets/chain-canvas';
import { FocusCard } from '../widgets/focus-card';
import { moveTarget } from './path-edit';
import {
  type Block,
  blockSummary,
  nameOf,
  readingsOf,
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
  toggle,
  offsets,
  position,
  inspect,
  notes,
  onNotes,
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
    cardSize?: {
      width: number;
      height: number;
      below?: number;
      /** Set while blocks are drawn as gear. */
      scale?: number;
    };
  };
  insetTop: number;
  locked: boolean;
  muted: boolean;
  add: (at: RouteAt) => void;
  levels: (side: 'in' | 'out') => void;
  move: (id: string, at: RouteAt) => void;
  remove: (id: string) => void;
  toggle: (id: string) => void;
  offsets: Offsets;
  position: (id: string, offset: Offsets[string]) => void;
  inspect: string | null;
  notes?: CanvasNoteData[];
  onNotes?: (notes: CanvasNoteData[]) => void;
}) {
  const [drag, setDrag] = useState<Offsets>();
  const scale = frame.cardSize?.scale;
  const blocks = new Map(rig.map((b) => [b.id, b]));
  const mapped = useMemo(() => routeGraph(route, glyphForBlock, true), [route]);
  const { graph, relative } = focusGraph(
    {
      ...mapped.graph,
      nodes: mapped.graph.nodes.map((n) => {
        const block = scale ? blocks.get(n.id) : undefined;
        return block
          ? {
              ...n,
              half: gearHalf(blockGear(lookOf(block)).kind, scale!),
              below: gearNameRoom(n.name, frame.cardSize!.width),
            }
          : n;
      }),
      cardSize: frame.cardSize,
      gap: mapped.lanes.length ? 100 : 80,
    },
    offsets,
    drag,
  );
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
        frame={{ ...frame, preserveZoom: frame.zoom !== undefined }}
        insetSide={frame.side}
        insetTop={insetTop}
        disabled={locked}
        flowing={!muted}
        off={(id) => blocks.get(id)?.enabled === false}
        notes={notes}
        onNotes={onNotes}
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
        onToggle={toggle}
        onRemove={remove}
        onPosition={(id, offset, phase) => {
          const local = relative(id, offset);
          setDrag(phase === 'move' ? { [id]: local } : undefined);
          if (phase === 'end') position(id, local);
        }}
        onKeyMove={(id, dir) => {
          const target = moveTarget(route, id, dir);
          if (target) move(id, target);
        }}
        card={(id) => {
          const block = blocks.get(id);
          return block
            ? {
                on: block.enabled,
                preview: block.preview ?? blockSummary(block),
              }
            : undefined;
        }}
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

/** Who made a block and what it is, which decide how it is drawn. */
function lookOf(b: Block) {
  const tone = b.gear.tone;
  const own = b.gear.maker === 'Oxidal';
  return {
    brand: tone
      ? ('tone3000' as const)
      : own
        ? ('oxidal' as const)
        : b.slot.type === 'LV2'
          ? ('lv2' as const)
          : undefined,
    effect: own ? oxidalEffectId(`oxidal ${b.gear.name}`) : undefined,
    category: tone?.gear?.replace(/ \(.*/, ''),
    glyph: glyphForBlock({
      kind: 'lv2',
      label: b.gear.name,
      role: b.category ?? b.slot.type,
      origin: tone && {
        kind: 'tone3000',
        gear: tone.gear?.replace(/ \(.*/, ''),
      },
    }),
  };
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
  // A sample capture has no TONE3000 details, and it is not a plug-in either.
  const plugin = b.slot.type === 'LV2';
  const look = lookOf(b);
  const kind = [...OXIDAL_EFFECTS, ...BUNDLED_EFFECTS].find(
    (effect) => effect.name === b.gear.name,
  )?.kind;
  return (
    <FocusCard
      name={nameOf(b)}
      enabled={b.enabled}
      pin={pin}
      unsaved={b.unsaved}
      category={
        tone?.gear?.replace(/ \(.*/, '') ??
        (plugin ? (b.category ?? kind) : b.slot.type)
      }
      icon={<b.slot.icon className="size-6!" />}
      brand={look.brand}
      detail={
        tone
          ? [
              tone.format,
              b.namSize === undefined ? undefined : sizeLabel(b.namSize),
            ]
              .filter(Boolean)
              .join(' · ')
          : b.gear.maker
      }
      photo={tone?.image}
      art={look.effect}
      drawing={look.glyph}
      readings={readingsOf(b)}
      summary={b.preview ?? blockSummary(b)}
      preview={!!b.preview}
      linked={inspect === b.id}
    />
  );
}
