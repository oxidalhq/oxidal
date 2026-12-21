// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';
import { expect, userEvent, within } from 'storybook/test';

import {
  type QuickFilter,
  type SoundFilter,
  SoundFilters,
  SoundGroupBy,
} from './sound-filters';

/**
 * A draft for the Oxidal sounds filters, for review: nine dropdowns and three
 * switches became a search box, one Filters button, three quick chips and the
 * list of what is narrowing the list. Not used by the app until approved.
 */
const meta: Meta = {
  id: 'patterns-oxidal-sounds-filters-draft',
  title: 'Classic/Tones/Sound filters (draft)',
  parameters: { layout: 'padded' },
};
export default meta;

const LISTS: Record<string, [string, string][]> = {
  genre: [
    ['Blues', 'Blues'],
    ['Funk', 'Funk'],
    ['Thrash', 'Thrash'],
    ['Doom and sludge', 'Doom and sludge'],
  ],
  era: ['60s', '70s', '80s', '90s', '2000s', 'Modern'].map((e) => [e, e]),
  layout: [
    ['plain', 'Plain rig, no scenes'],
    ['scenes', 'With scenes'],
  ],
  build: [
    ['full-rig', 'Full rig'],
    ['amp-and-cabinet', 'Amp and cabinet'],
  ],
  engine: [
    ['hybrid', 'Hybrid'],
    ['tone3000-a2-lite', 'TONE3000 · A2 Lite'],
  ],
  complexity: ['Simple', 'Layered', 'Complex', 'Extreme'].map((c) => [
    c.toLowerCase(),
    c,
  ]),
  effect: [
    ['GxTubeScreamer', 'GxTubeScreamer'],
    ['LittleFly', 'LittleFly'],
    ['Oxidal Bloom (Stereo)', 'Oxidal Bloom (Stereo)'],
  ],
  family: ['Guitarix', 'LittleFly', 'MDA', 'Oxidal', 'x42'].map((f) => [f, f]),
};
const DEFS: [string, string, string][] = [
  ['genre', 'Genre', 'Style'],
  ['era', 'Era', 'Style'],
  ['layout', 'Layout', 'How it is built'],
  ['build', 'Build', 'How it is built'],
  ['engine', 'Engine', 'How it is built'],
  ['complexity', 'Complexity', 'How it is built'],
  ['effect', 'Effect', 'Plugins'],
  ['family', 'LV2 family', 'Plugins'],
];

function Demo({ start = {} }: { start?: Record<string, string> }) {
  const [query, setQuery] = React.useState('');
  const [values, setValues] = React.useState<Record<string, string>>(start);
  const [quick, setQuick] = React.useState<Record<string, boolean>>({});
  const [groupBy, setGroupBy] = React.useState<'genre' | 'engine'>('genre');
  const filters: SoundFilter[] = DEFS.map(([id, label, group]) => ({
    id,
    label,
    group,
    value: values[id] ?? 'all',
    options: LISTS[id]!,
  }));
  const chips: QuickFilter[] = (
    [
      ['ready', 'Ready to play'],
      ['band', 'Show band'],
      ['chug', 'Will It Chug'],
    ] as const
  ).map(([id, label]) => ({
    id,
    label,
    kind: id,
    pressed: !!quick[id],
  }));
  const narrowed =
    Object.values(values).filter((v) => v !== 'all').length +
    Object.values(quick).filter(Boolean).length;
  return (
    <div className="grid gap-3">
      <SoundFilters
        query={query}
        onQuery={setQuery}
        filters={filters}
        onFilter={(id, value) => setValues((v) => ({ ...v, [id]: value }))}
        quick={chips}
        onQuick={(id, on) => setQuick((q) => ({ ...q, [id]: on }))}
        onClear={() => {
          setValues({});
          setQuick({});
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="m-0 text-sm">
          {narrowed > 0 ? '10 of 284 sounds' : '284 sounds'}
        </p>
        <SoundGroupBy value={groupBy} onValue={setGroupBy} />
      </div>
    </div>
  );
}

export const Idle: StoryObj = {
  name: 'Nothing narrowed',
  render: () => <Demo />,
};

export const Narrowed: StoryObj = {
  name: 'Narrowed',
  render: () => <Demo start={{ era: '90s', family: 'LittleFly' }} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Will It Chug' }));
    await expect(
      canvas.getByRole('button', { name: 'Remove filter Era 90s' }),
    ).toBeInTheDocument();
  },
};
