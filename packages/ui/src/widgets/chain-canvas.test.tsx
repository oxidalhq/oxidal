// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import type { ChainGraph } from '../lib/chain-graph';
import { newNoteId } from './canvas-note-state';
import { ChainCanvas } from './chain-canvas';
import { PanZoom } from './pan-zoom';

beforeAll(() => {
  // jsdom has no ResizeObserver; the canvas uses one to fit itself to the space.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
beforeEach(() => localStorage.clear());
afterEach(cleanup);

const graph: ChainGraph = {
  nodes: [
    { id: 'in', kind: 'cap', name: 'IN', col: 0, row: 0 },
    { id: 'gate', kind: 'block', glyph: 'gate', name: 'Gate', col: 1, row: 0 },
    {
      id: 'amp',
      kind: 'block',
      glyph: 'amp',
      name: 'Plexi 50',
      col: 2,
      row: 0,
    },
    { id: 'out', kind: 'cap', name: 'OUT', col: 3, row: 0 },
  ],
  edges: [
    ['in', 'gate'],
    ['gate', 'amp'],
    ['amp', 'out'],
  ],
};
const choices = [
  { glyph: 'delay' as const, name: 'Delay' },
  { glyph: 'reverb' as const, name: 'Reverb' },
];

it('draws every block by name and selects one when pressed', async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  render(<ChainCanvas graph={graph} selected={null} onSelect={onSelect} />);
  expect(screen.getByRole('button', { name: 'Gate' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Plexi 50' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Plexi 50' }));
  expect(onSelect).toHaveBeenCalledWith('amp');
});

it('is view-only without edit callbacks: no add buttons, and says why', () => {
  render(
    <ChainCanvas
      graph={graph}
      selected={null}
      onSelect={() => undefined}
      readOnlyNote="This preset’s routing cannot be edited here."
    />,
  );
  expect(
    screen.queryByRole('button', { name: /Add a block between/ }),
  ).toBeNull();
  expect(
    screen.getByText('This preset’s routing cannot be edited here.'),
  ).toBeVisible();
});

it('offers a + on every connection and reports what was added where', async () => {
  const user = userEvent.setup();
  const onInsert = vi.fn();
  render(
    <ChainCanvas
      graph={graph}
      selected={null}
      onSelect={() => undefined}
      choices={choices}
      onInsert={onInsert}
    />,
  );
  const adds = screen.getAllByRole('button', { name: /Add a block between/ });
  expect(adds).toHaveLength(3);
  await user.click(
    screen.getByRole('button', {
      name: 'Add a block between Gate and Plexi 50',
    }),
  );
  await user.click(screen.getByRole('button', { name: /Add a block here/ }));
  await user.click(screen.getByRole('button', { name: 'Delay' }));
  expect(onInsert).toHaveBeenCalledWith(['gate', 'amp'], choices[0]);
});

it('offers a parallel path only when the owner can branch', async () => {
  const user = userEvent.setup();
  const onBranch = vi.fn();
  render(
    <ChainCanvas
      graph={graph}
      selected={null}
      onSelect={() => undefined}
      choices={choices}
      onBranch={onBranch}
    />,
  );
  await user.click(
    screen.getByRole('button', {
      name: 'Add a block between Gate and Plexi 50',
    }),
  );
  expect(screen.queryByRole('button', { name: /Add a block here/ })).toBeNull();
  await user.click(
    screen.getByRole('button', { name: /Branch a parallel path here/ }),
  );
  await user.click(screen.getByRole('button', { name: 'Reverb' }));
  expect(onBranch).toHaveBeenCalledWith(['gate', 'amp'], choices[1]);
});

it('moves along the chain with the arrow keys', async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  render(<ChainCanvas graph={graph} selected="gate" onSelect={onSelect} />);
  screen.getByRole('application').focus();
  await user.keyboard('{ArrowRight}');
  expect(onSelect).toHaveBeenCalledWith('amp');
});

it('shows the same chain as a list, its blocks in signal order', async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  render(<ChainCanvas graph={graph} selected={null} onSelect={onSelect} />);
  await user.click(
    screen.getByRole('button', { name: 'Show the chain as a list' }),
  );
  expect(screen.getByText('Signal chain as a list')).toBeVisible();
  // Blocks as rows in signal order, with no connection text.
  const rows = screen
    .getAllByRole('button')
    .map((b) => b.textContent ?? '')
    .filter((t) => /Gate|Plexi 50/.test(t));
  expect(rows.findIndex((t) => t.includes('Gate'))).toBeLessThan(
    rows.findIndex((t) => t.includes('Plexi 50')),
  );
  expect(screen.queryByText(/goes to/)).toBeNull();
  await user.click(screen.getByRole('button', { name: /Gate/ }));
  expect(onSelect).toHaveBeenCalledWith('gate');
  await user.click(screen.getByRole('button', { name: 'Show the map' }));
  expect(screen.getByRole('application')).toBeVisible();
});

it('keeps the minimap off until asked, and remembers the choice', async () => {
  const user = userEvent.setup();
  render(
    <ChainCanvas graph={graph} selected={null} onSelect={() => undefined} />,
  );
  expect(
    screen.queryByRole('group', { name: 'Chain overview map' }),
  ).toBeNull();
  const toggle = screen.getByRole('button', { name: 'Minimap' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await user.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByRole('group', { name: 'Chain overview map' }),
  ).toBeVisible();
  expect(localStorage.getItem('oxidal.canvas.minimap')).toBe('true');
  await user.click(toggle);
  expect(
    screen.queryByRole('group', { name: 'Chain overview map' }),
  ).toBeNull();
});

it('tints only sounding scene connections and keeps the selected dashed arrows visible', () => {
  const props = {
    graph,
    selected: 'gate',
    onSelect: () => {},
    flowing: true,
    tint: (id: string) => (id === 'gate' ? 'var(--scene-1)' : undefined),
  };
  const { container, rerender } = render(<ChainCanvas {...props} />);
  const wires = () => container.querySelectorAll('path[data-in-scene]');
  expect(wires()).toHaveLength(0);
  rerender(<ChainCanvas {...props} tintWires />);
  expect(wires()).toHaveLength(2);
  for (const wire of wires()) {
    expect(wire).toHaveAttribute('stroke-dasharray', '5 5');
    expect(wire).toHaveAttribute('marker-end', 'url(#chain-arrowHi)');
  }
  rerender(<ChainCanvas {...props} tintWires off={(id) => id === 'amp'} />);
  expect(wires()).toHaveLength(1);
});

for (const surface of ['Map', 'Tree']) {
  it.each([true, false])(
    surface + ' wheel zoom is scoped to the free canvas (%s)',
    (freePan) => {
      const { container } = render(
        surface === 'Map' ? (
          <ChainCanvas
            graph={graph}
            selected={null}
            onSelect={() => undefined}
            freePan={freePan}
          />
        ) : (
          <PanZoom freePan={freePan}>
            <div>Tree</div>
          </PanZoom>
        ),
      );
      const drawing =
        container.querySelector<HTMLElement>('[style*="scale("]')!;
      const view = () =>
        drawing.style.transform
          .match(/-?[0-9.]+(?:e[+-]?[0-9]+)?/gi)!
          .map(Number);
      const wheel = (deltaY: number, options = {}) =>
        fireEvent.wheel(drawing, {
          deltaY,
          clientX: 170,
          clientY: 90,
          ...options,
        });
      wheel(-100);
      const [x, y, scale] = view() as [number, number, number];
      if (freePan) {
        expect(scale).toBeCloseTo(Math.exp(0.25));
        expect(x).toBeCloseTo(170 * (1 - scale));
        expect(y).toBeCloseTo(90 * (1 - scale));
        wheel(100);
        expect(view()[2]).toBeCloseTo(1);
        wheel(-3, { deltaMode: 1 });
        expect(view()[2]).toBeCloseTo(Math.exp(0.24));
      } else {
        expect(scale).toBe(1);
        expect(y).not.toBe(0);
      }
      const before = view()[2]!;
      wheel(0, { deltaX: 45 });
      expect(view()[2]).toBe(before);
      wheel(10, { ctrlKey: true });
      expect(view()[2]).toBeCloseTo(before * Math.exp(-0.1));
    },
  );
}

it('distinguishes free placement from stretching and signal order', () => {
  const { rerender } = render(
    <ChainCanvas
      graph={graph}
      selected={null}
      onSelect={vi.fn()}
      freePan
      onPosition={vi.fn()}
      onMove={vi.fn()}
      onEndpoint={vi.fn()}
    />,
  );
  expect(screen.getByRole('button', { name: 'Gate' })).toHaveClass(
    'cursor-move',
  );
  expect(screen.getAllByTitle(/Drag to stretch the chain/)).toHaveLength(2);
  for (const end of screen.getAllByTitle(/Drag to stretch the chain/))
    expect(end).toHaveClass('cursor-ew-resize');
  rerender(
    <ChainCanvas
      graph={graph}
      selected={null}
      onSelect={vi.fn()}
      onMove={vi.fn()}
    />,
  );
  expect(screen.getByRole('button', { name: 'Gate' })).toHaveClass(
    'cursor-grab',
  );
});

it('opens a split’s paths from its junction instead of selecting it', () => {
  const onSelect = vi.fn();
  const onJunction = vi.fn();
  render(
    <ChainCanvas
      graph={{
        nodes: [
          { id: 'in', kind: 'cap', name: 'IN', col: 0, row: 0 },
          {
            id: 's1:split',
            kind: 'cap',
            junction: 'split',
            name: '◆',
            col: 1,
            row: 0,
          },
          { id: 'a', kind: 'block', glyph: 'amp', name: 'A', col: 2, row: 0 },
          { id: 'b', kind: 'block', glyph: 'amp', name: 'B', col: 2, row: 1 },
          {
            id: 's1:merge',
            kind: 'cap',
            junction: 'merge',
            name: 'Σ',
            col: 3,
            row: 0,
          },
          { id: 'out', kind: 'cap', name: 'OUT', col: 4, row: 0 },
        ],
        edges: [
          ['in', 's1:split'],
          ['s1:split', 'a'],
          ['s1:split', 'b'],
          ['a', 's1:merge'],
          ['b', 's1:merge'],
          ['s1:merge', 'out'],
        ],
      }}
      selected={null}
      onSelect={onSelect}
      freePan
      onPosition={vi.fn()}
      onJunction={onJunction}
    />,
  );
  const split = screen.getByRole('button', { name: 'Split junction' });
  expect(split).toHaveAttribute('title', 'Drag to position · Click for paths');
  fireEvent.click(split);
  expect(onJunction).toHaveBeenCalledWith('s1:split');
  fireEvent.click(screen.getByRole('button', { name: 'Merge junction' }));
  expect(onJunction).toHaveBeenCalledWith('s1:merge');
  expect(onSelect).not.toHaveBeenCalled();
});

it('keeps blocks, wires and notes on their own bottom layer', () => {
  const { container } = render(
    <ChainCanvas
      graph={graph}
      selected={null}
      onSelect={() => {}}
      notes={[{ id: 'n', tone: 'paper', x: 0, y: 0, text: 'Note' }]}
      onNotes={() => {}}
    />,
  );
  const canvas = container.querySelector('[data-slot="chain-canvas"]')!;
  // A stacking context at z 0: notes (z 15) and + buttons (z 10) stay
  // under the readings, editors, docks and header drawn around the canvas.
  expect(canvas).toHaveClass('isolate', 'z-0');
  expect(canvas.querySelector('[data-slot="canvas-notes"]')).not.toBeNull();
});

it('types every key into a note, even the canvas shortcuts', async () => {
  const id = newNoteId();
  render(
    <ChainCanvas
      graph={graph}
      selected={null}
      onSelect={() => {}}
      notes={[{ id, tone: 'paper', x: 0, y: 0, text: '' }]}
      onNotes={() => {}}
    />,
  );
  const field = screen.getByRole('textbox');
  await userEvent.type(field, 'Bar 0-4 +2');
  expect(field).toHaveValue('Bar 0-4 +2');
});

it('tags a card whose model is loading or failed, and leaves a ready one alone', () => {
  render(
    <ChainCanvas
      graph={graph}
      selected=""
      onSelect={() => undefined}
      card={(id) =>
        id === 'gate'
          ? { load: 'loading' }
          : id === 'amp'
            ? { load: 'failed' }
            : undefined
      }
    />,
  );
  const gate = screen.getByRole('button', { name: /^Gate/ });
  const amp = screen.getByRole('button', { name: /^Plexi 50/ });
  expect(gate).toHaveAccessibleName(/Loading/);
  expect(gate).toHaveTextContent('Loading');
  expect(amp).toHaveAccessibleName(/Failed to load/);
  expect(amp).toHaveTextContent('Failed');
});

it('offers On/Off and Delete per block, and only what each block allows', async () => {
  const user = userEvent.setup();
  const onToggle = vi.fn();
  const onRemove = vi.fn();
  render(
    <ChainCanvas
      graph={graph}
      selected={null}
      onSelect={() => undefined}
      onToggle={onToggle}
      onRemove={onRemove}
      actions={(id) => ({ toggle: true, remove: id === 'gate' })}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Delete Gate' }));
  expect(onRemove).toHaveBeenCalledWith('gate');
  await user.click(screen.getByRole('button', { name: 'Bypass Plexi 50' }));
  expect(onToggle).toHaveBeenCalledWith('amp');
  expect(screen.queryByRole('button', { name: 'Delete Plexi 50' })).toBeNull();
});

it('keeps the drag handle inside the hover bar with a mouse', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(hover: hover)',
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  const { container } = render(
    <ChainCanvas
      graph={graph}
      selected="amp"
      onSelect={() => undefined}
      onMove={() => undefined}
      onToggle={() => undefined}
      onRemove={() => undefined}
    />,
  );
  const grips = [...container.querySelectorAll('[data-slot="drag-grip"]')];
  expect(grips.length).toBeGreaterThan(0);
  for (const grip of grips)
    expect(grip.parentElement).toHaveAttribute('data-slot', 'block-bar');
  vi.unstubAllGlobals();
});
