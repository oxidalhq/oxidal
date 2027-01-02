// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { GitFork, GitMerge } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { type CSSProperties, useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import '../focus/rig-focus.css';
import type { BlockReading } from '../lib/block-readings';
import type { ChainGraph, GraphNode } from '../lib/chain-graph';
import { focusGraph } from '../lib/focus-graph';
import {
  blockGear,
  gearCard,
  gearHalf,
  gearNameRoom,
  type Maker,
} from '../lib/gear';
import type { OxidalEffectId } from '../lib/oxidal-art';
import { sceneColour } from '../lib/scene-colours';
import { ChainCanvas } from './chain-canvas';
import { GearCard } from './gear-card';
import { ScenePad } from './scene-pad';

/**
 * Which gear belongs to the playing scene. Gear the scene is silent on steps
 * back with its cables. The cables that carry sound take the scene's colour.
 */
const meta: Meta = {
  title: 'Focus/Rig/Playing scene',
  parameters: { layout: 'fullscreen' },
};
export default meta;

type Piece = {
  name: string;
  brand: Maker;
  glyph?: 'combo' | 'pedal';
  effect?: OxidalEffectId;
  photo?: string;
  enabled?: boolean;
};
const KNOBS: BlockReading[] = [0.3, 0.6, 0.5].map((at, i) => ({
  symbol: `knob-${i}`,
  label: `Knob ${i + 1}`,
  value: String(at * 10),
  varies: false,
  at,
}));
const PATHS: Piece[][] = [
  [
    {
      name: 'Glass combo, clean',
      brand: 'tone3000',
      glyph: 'combo',
      photo: '/examples/gear-combo.svg',
    },
  ],
  [
    {
      name: 'Chime combo, edge of breakup',
      brand: 'tone3000',
      glyph: 'combo',
      photo: '/examples/gear-cab.svg',
    },
  ],
  [
    {
      name: 'Green drive',
      brand: 'tone3000',
      glyph: 'pedal',
      photo: '/examples/gear-pedal.svg',
    },
    {
      name: 'Tweed stack, crunch',
      brand: 'tone3000',
      glyph: 'combo',
      photo: '/examples/gear-head.svg',
    },
  ],
  [{ name: 'Modern stack, lead', brand: 'tone3000', glyph: 'combo' }],
];
const SHARED: Piece[] = [
  { name: 'Compressor', brand: 'lv2' },
  // Switched off, and sound still passes through it.
  { name: 'Echo (Stereo)', brand: 'oxidal', effect: 'echo', enabled: false },
  { name: 'Bloom (Stereo)', brand: 'oxidal', effect: 'bloom' },
];
const SCENES = [
  { id: 'clean', name: 'Clean', paths: [0] },
  { id: 'chime', name: 'Chime', paths: [0, 1] },
  { id: 'crunch', name: 'Crunch', paths: [2] },
  { id: 'lead', name: 'Lead', paths: [2, 3] },
];

const pieces = new Map<string, Piece>();
const graph: ChainGraph = (() => {
  const nodes: GraphNode[] = [];
  const edges: ChainGraph['edges'] = [];
  const middle = (PATHS.length - 1) / 2;
  const block = (id: string, piece: Piece, row: number, lane?: number) => {
    pieces.set(id, piece);
    nodes.push({ id, kind: 'block', name: piece.name, col: 0, row, lane });
  };
  const cap = (id: string, junction?: 'split' | 'merge') =>
    nodes.push({
      id,
      kind: 'cap',
      junction,
      name: id.toUpperCase(),
      col: 0,
      row: middle,
    });
  cap('in');
  block('comp', SHARED[0]!, middle);
  cap('split', 'split');
  edges.push(['in', 'comp'], ['comp', 'split']);
  PATHS.forEach((path, lane) => {
    let from = 'split';
    path.forEach((piece, i) => {
      const id = `path-${lane}-${i}`;
      block(id, piece, lane, lane);
      edges.push([from, id]);
      from = id;
    });
    edges.push([from, 'merge']);
  });
  cap('merge', 'merge');
  block('echo', SHARED[1]!, middle);
  block('bloom', SHARED[2]!, middle);
  cap('out');
  edges.push(['merge', 'echo'], ['echo', 'bloom'], ['bloom', 'out']);
  return { nodes, edges };
})();

function SceneRig() {
  const [scene, setScene] = useState(3);
  const [selected, setSelected] = useState<string | null>(null);
  const [phone] = useState(() => window.innerWidth < 700);
  const card = gearCard(phone);
  const plays = (id: string) => {
    const path = /^path-(\d+)/.exec(id)?.[1];
    return path === undefined || SCENES[scene]!.paths.includes(Number(path));
  };
  const placed = focusGraph(
    {
      ...graph,
      cardSize: card,
      gap: 100,
      nodes: graph.nodes.map((n) => {
        const piece = pieces.get(n.id);
        return piece
          ? {
              ...n,
              half: gearHalf(blockGear(piece).kind, card.scale),
              below: gearNameRoom(n.name, card.width),
            }
          : n;
      }),
    },
    {},
  ).graph;
  return (
    <div className="rf relative flex h-screen flex-col" data-overview="true">
      <div className="z-10 flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap gap-2">
          {SCENES.map((s, i) => (
            <ScenePad
              key={s.id}
              scene={{ ...s, number: i + 1, colour: sceneColour(i) }}
              active={i === scene}
              onSelect={() => setScene(i)}
            />
          ))}
        </div>
      </div>
      <div
        className="rf-graph relative min-h-0 flex-1"
        style={
          {
            '--rf-gear-scale': card.scale,
            '--rf-card-width': `${card.width}px`,
            '--rf-card-height': `${card.height}px`,
          } as CSSProperties
        }
      >
        <nav
          aria-label="Signal path"
          className="rf-path"
          style={{ position: 'absolute', inset: 0 }}
        >
          <ChainCanvas
            graph={placed}
            selected={selected}
            onSelect={setSelected}
            toolbar="none"
            freePan
            frame={{ right: 0, bottom: 24 }}
            flowing
            tintWires
            tint={(id) => (plays(id) ? sceneColour(scene) : undefined)}
            wire={(id) => (pieces.has(id) ? sceneColour(scene) : undefined)}
            silent={(id) => pieces.has(id) && !plays(id)}
            card={() => ({ on: true })}
            laneLabel={(i) =>
              `Path ${i + 1}${SCENES[scene]!.paths.includes(i) ? '' : ' · Off'}`
            }
            nodeContent={(n) => {
              const piece = pieces.get(n.id);
              if (n.id === 'in' || n.id === 'out') return n.name;
              if (!piece) {
                const Icon = n.junction === 'split' ? GitFork : GitMerge;
                return <Icon size={29} aria-label={n.name} />;
              }
              return (
                <span>
                  <GearCard
                    {...piece}
                    enabled={piece.enabled !== false}
                    knobs={KNOBS}
                  />
                </span>
              );
            }}
          />
        </nav>
      </div>
    </div>
  );
}

/** Choose a scene: the path of the sound can be followed from IN to OUT. */
export const PlayingScene: StoryObj = {
  render: () => <SceneRig />,
  play: async ({ canvasElement }) => {
    const ui = within(canvasElement);
    const resting = () =>
      canvasElement.querySelectorAll('[data-block][data-resting]').length;
    await expect(resting()).toBe(2);
    await userEvent.click(ui.getByRole('button', { name: /Clean/ }));
    await expect(resting()).toBe(4);
    // The line runs on through Echo, which is switched off.
    for (const edge of ['in', 'merge', 'echo', 'bloom'])
      await expect(
        canvasElement.querySelector(`path[data-edge-from='${edge}']`),
      ).toHaveAttribute('data-in-scene');
  },
};
