// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import type { ChainGraph } from '../lib/chain-graph';
import { ChainCanvas } from '../widgets/chain-canvas';

export default {
  id: 'focus-experience-insertion',
  title: 'Focus/Experience/Adding effects',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

const empty: ChainGraph = {
  nodes: [
    { id: 'in', kind: 'cap', name: 'IN', col: 0, row: 0 },
    { id: 'out', kind: 'cap', name: 'OUT', col: 1, row: 0 },
  ],
  edges: [['in', 'out']],
};
const bloom: ChainGraph = {
  nodes: [
    empty.nodes[0]!,
    {
      id: 'bloom',
      kind: 'block',
      name: 'Bloom',
      glyph: 'reverb',
      col: 1,
      row: 0,
    },
    { ...empty.nodes[1]!, col: 2 },
  ],
  edges: [
    ['in', 'bloom'],
    ['bloom', 'out'],
  ],
  cardSize: { width: 224, height: 114 },
  gap: 80,
};

function FirstEffect() {
  const [added, setAdded] = useState(false);
  const [choosing, setChoosing] = useState(false);
  return (
    <main className="relative h-[720px] bg-background">
      <ChainCanvas
        freePan
        toolbar="none"
        insetTop={128}
        frame={{
          right: 0,
          bottom: added ? 390 : 68,
          editorBottom: 390,
          zoom: 1,
        }}
        graph={added ? bloom : empty}
        selected={added ? 'bloom' : null}
        onSelect={() => {}}
        onPlus={() => (added ? setChoosing(true) : setAdded(true))}
        plusLabel={([from]) =>
          !added
            ? 'Add Bloom'
            : from === 'bloom'
              ? 'Add after Bloom'
              : 'Add before Bloom'
        }
      />
      {added && (
        <section
          aria-label="Bloom editor"
          className="absolute bottom-[72px] left-1/2 h-[310px] w-[min(780px,96%)] -translate-x-1/2 rounded-xl border bg-card p-5"
        >
          <h2 className="font-bold">Bloom</h2>
          <label className="grid gap-3 py-4">
            Mix
            <input type="range" defaultValue="30" />
          </label>
          <p role="status">
            {choosing ? 'Choose another effect' : 'Select + after Bloom'}
          </p>
        </section>
      )}
    </main>
  );
}
export const ShortScreen: StoryObj = {
  render: () => <FirstEffect />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Add Bloom' }),
    );
    const next = await canvas.findByRole('button', { name: 'Add after Bloom' });
    const editor = canvas.getByRole('region', { name: 'Bloom editor' });
    await waitFor(() =>
      expect(next.getBoundingClientRect().bottom + 8).toBeLessThanOrEqual(
        editor.getBoundingClientRect().top,
      ),
    );
  },
};
