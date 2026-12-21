// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { NotePencil } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import {
  branchBlock,
  type ChainGraph,
  insertBlock,
  moveBlock,
} from '../lib/chain-graph';
import { notePoint } from '../lib/note-space';
import { FocusCanvasMenu } from '../patterns/focus-canvas-menu';
import { type CanvasNoteData } from './canvas-note';
import { newNoteId } from './canvas-note-state';
import { ChainCanvas } from './chain-canvas';
import { SERIAL } from './chain-canvas.fixtures';

/**
 * The chain drawn as a map. Try: drag to pan, ⌘-scroll or pinch to zoom, click
 * a block to centre it, press the + on a connection, drag a block onto a
 * connection, and switch to the list view. View-only shows what a preset
 * whose routing cannot be edited looks like.
 */
const meta: Meta = {
  id: 'widgets-chain-canvas',
  title: 'Shared/Widgets/Chain canvas',
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj;

const CHOICES = [
  { glyph: 'od' as const, name: 'Overdrive' },
  { glyph: 'comp' as const, name: 'Compressor' },
  { glyph: 'chorus' as const, name: 'Chorus' },
  { glyph: 'delay' as const, name: 'Delay' },
  { glyph: 'reverb' as const, name: 'Reverb' },
  { glyph: 'trem' as const, name: 'Tremolo' },
];

function Editable({ start }: { start: ChainGraph }) {
  const [graph, setGraph] = useState(start);
  const [selected, setSelected] = useState<string | null>(null);
  const id = () => `n${Date.now()}`;
  return (
    <div className="h-screen bg-background">
      <ChainCanvas
        graph={graph}
        selected={selected}
        onSelect={setSelected}
        choices={CHOICES}
        onInsert={(edge, c) => {
          const n = id();
          setGraph((g) => insertBlock(g, edge, c, n));
          setSelected(n);
        }}
        onBranch={(edge, c) => {
          const n = id();
          setGraph((g) => branchBlock(g, edge, c, n));
          setSelected(n);
        }}
        onMove={(block, edge) => setGraph((g) => moveBlock(g, block, edge))}
      />
    </div>
  );
}

/** A plain chain. It fits and stays still; edit it with the + and by dragging. */
export const Serial: Story = { render: () => <Editable start={SERIAL} /> };

/**
 * A block whose model is still loading is tagged Loading and pulses gently (it
 * holds still with reduced motion); one that could not load is tagged Failed.
 * The tag sits on the top edge, so the chain never moves when it appears.
 */
export const LoadingAndFailed: Story = {
  render: () => (
    <div className="h-screen bg-background">
      <ChainCanvas
        graph={SERIAL}
        selected="delay"
        onSelect={() => undefined}
        card={(id) =>
          id === 'gate'
            ? { caption: 'TONE3000 · Model', load: 'loading' }
            : id === 'amp'
              ? { caption: 'TONE3000 · Amp', load: 'failed' }
              : undefined
        }
      />
    </div>
  ),
};

/** A preset whose routing cannot be edited: drawn, selectable, no + and no drag. */
export const ViewOnly: Story = {
  render: () => (
    <div className="h-screen bg-background">
      <ChainCanvas
        graph={SERIAL}
        selected="amp"
        onSelect={() => undefined}
        readOnlyNote="This preset’s routing cannot be edited here."
      />
    </div>
  ),
};

/**
 * A TONE3000 chain with a free position: the connection + chooses where to
 * insert it. The free position is not drawn as a second + tile.
 */
export const FreeSlot: Story = {
  render: function Render() {
    const [chosen, setChosen] = useState<string | null>(null);
    return (
      <div className="grid h-screen grid-rows-[minmax(0,1fr)_auto] bg-background">
        <ChainCanvas
          graph={{
            nodes: [
              { id: 'in', kind: 'cap', name: 'IN', col: 0, row: 0 },
              {
                id: 'amp',
                kind: 'block',
                glyph: 'amp',
                name: 'Mesa 90s Dual Rectifier',
                col: 1,
                row: 0,
              },
              {
                id: 'verb',
                kind: 'block',
                glyph: 'reverb',
                name: 'Hall reverb',
                col: 2,
                row: 0,
              },
              { id: 'out', kind: 'cap', name: 'OUT', col: 3, row: 0 },
            ],
            edges: [
              ['in', 'amp'],
              ['amp', 'verb'],
              ['verb', 'out'],
            ],
          }}
          selected={null}
          onSelect={() => {}}
          onPlus={([from, to]) => setChosen(`${from}:${to}`)}
          plusLabel={([from, to]) => `Add between ${from} and ${to}`}
        />
        <p className="m-0 p-3 text-sm" role="status">
          {chosen ? 'Choosing a block for the free position…' : ''}
        </p>
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add between amp and verb' }),
    );
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Choosing a block for the free position',
    );
  },
};

/** An empty native lane has one slot, without extra line insertion controls. */
export const EmptyNativeLane: Story = {
  render: function Render() {
    const [chosen, setChosen] = useState(false);
    return (
      <div className="grid h-screen grid-rows-[minmax(0,1fr)_auto] bg-background">
        <ChainCanvas
          graph={{
            nodes: [
              { id: 'in', kind: 'cap', name: 'IN', col: 0, row: 0 },
              {
                id: 'free',
                kind: 'slot',
                name: 'Add a block here',
                col: 1,
                row: 0,
              },
              { id: 'out', kind: 'cap', name: 'OUT', col: 2, row: 0 },
            ],
            edges: [
              ['in', 'free'],
              ['free', 'out'],
            ],
          }}
          selected={null}
          onSelect={() => setChosen(true)}
        />
        <p role="status">{chosen ? 'Choosing a block…' : 'Empty chain'}</p>
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add a block here' }),
    );
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Choosing a block',
    );
  },
};

const FIRST_NOTES: CanvasNoteData[] = [
  {
    id: 'bridge',
    text: '**Bridge:** kick the delay on and back the gain off __a notch__.',
    tone: 'paper',
    x: 40,
    y: -150,
  },
  {
    id: 'mids',
    text: 'Mids at 2 o’clock in small rooms.',
    tone: 'sage',
    x: 100,
    y: 80,
    perform: true,
  },
  {
    id: 'idea',
    text: 'Riff idea: drop D, *palm-muted* 8ths\n~~Try the chorus pre-delay longer~~',
    tone: 'sky',
    x: 660,
    y: 170,
  },
  {
    id: 'chords',
    text: 'G           D\nWalking down to the water\nEm          C\nWaiting for the light',
    tone: 'rose',
    x: 640,
    y: -190,
    fixed: true,
  },
];

function WithNotes() {
  const [notes, setNotes] = useState(FIRST_NOTES);
  const [selected, setSelected] = useState<string | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const add = (x: number, y: number) =>
    setNotes((all) => [
      ...all,
      { id: newNoteId(), text: '', tone: 'paper', x, y },
    ]);
  return (
    <div ref={holder} className="h-screen bg-background">
      <FocusCanvasMenu
        onFit={() => {}}
        onTidy={() => {}}
        onAddNote={(point) => {
          const canvas = holder.current?.querySelector(
            '[data-slot="chain-canvas"]',
          );
          const at = canvas && notePoint(canvas, point.x, point.y);
          if (at) add(at.x, at.y);
        }}
      >
        <ChainCanvas
          graph={SERIAL}
          selected={selected}
          onSelect={setSelected}
          freePan
          notes={notes}
          onNotes={setNotes}
          noteRestAfter={8000}
          toolbarExtra={
            <Button
              size="sm"
              variant="ghost"
              onClick={() => add(250 + notes.length * 24, -250)}
            >
              <NotePencil aria-hidden="true" />
              Add note
            </Button>
          }
        />
      </FocusCanvasMenu>
    </div>
  );
}

/**
 * Notes on the canvas, for anything: a stage reminder for the amp, a
 * cue for the bridge, a riff, or lyrics with chords in fixed-width text. They are saved with the preset,
 * never change the sound and stay apart from the chain. Add one with Add
 * note, or right-click (press and hold on touch) empty canvas for "Add note
 * here". Edit a note to get bold, italic, underline and strike-through
 * (⌘B, ⌘I, ⌘U, ⌘⇧X) and a character count. Drag a note by its grip, resize it from its corner, press its text
 * to edit, and use its ⋯ menu for colour, showing it on Perform and removing
 * it. Left alone, notes rest like docks and come back when the pointer is
 * near.
 */
export const CanvasNotes: Story = {
  render: () => <WithNotes />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const notes = await canvas.findAllByRole('note');
    await expect(notes).toHaveLength(4);
    await expect(
      canvas.getByRole('note', { name: /Mids at 2 o’clock/ }),
    ).toContainElement(canvas.getByRole('img', { name: 'Shown on Perform' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Add note' }));
    const field = await canvas.findByRole('textbox', { name: 'Note text' });
    await userEvent.type(field, 'Ask the sound engineer for more monitor');
    await userEvent.keyboard('{Escape}');
    await expect(
      canvas.getByRole('note', { name: /more monitor/ }),
    ).toBeVisible();
    // Right-click on empty canvas offers a note there.
    await userEvent.pointer({
      keys: '[MouseRight]',
      target: canvas.getByRole('application'),
      coords: { clientX: 200, clientY: 120 },
    });
    await userEvent.click(
      await within(document.body).findByRole('button', {
        name: 'Add note here',
      }),
    );
    await expect(await canvas.findAllByRole('note')).toHaveLength(6);
  },
};
