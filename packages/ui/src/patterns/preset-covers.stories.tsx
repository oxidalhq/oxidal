// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import {
  type PresetCover,
  PresetCovers,
  type PresetSource,
  PresetSourceTabs,
} from './preset-covers';

const meta: Meta = {
  id: 'patterns-preset-covers',
  title: 'Classic/Tones/Preset covers',
  parameters: { layout: 'padded' },
};
export default meta;

const picture = (i: number, title: string) => ({
  src: i % 2 ? '/examples/plugin-art.svg' : '/examples/amp-head.svg',
  title,
});
const cover = (
  id: string,
  name: string,
  blocks: number,
  pictures: number,
): PresetCover & { factory: boolean } => ({
  id,
  name,
  caption: `${blocks} blocks${pictures ? ` · ${pictures} with artwork` : ''}`,
  pictures: Array.from({ length: pictures }, (_, i) =>
    picture(i, `Model ${i + 1}`),
  ),
  factory: false,
});

/** The TONE3000 plugin's own factory presets and two the player imported. */
const PRESETS = [
  ...[
    'Ampeg Bass Drive',
    'Bogner Fullstack',
    'Dumble Spread',
    'Marshall Bluesbreaker',
    'Matchless Crunch',
    'Mesa Pitch Shift',
    'Stereo Crunch Verb',
    'Stereo Fuzz',
  ].map((name, i) => ({
    ...cover(`f${i}`, name, 10, 3),
    factory: true,
  })),
  cover('i1', 'For the Love of God', 4, 3),
  // Its pictures were removed from TONE3000: the cover shows its letter.
  {
    ...cover('i2', 'Psychosocial', 4, 0),
    pictures: [{ src: '/examples/missing.png', title: 'Removed' }],
  },
];

function Demo() {
  const [source, setSource] = useState<PresetSource>('all');
  const [playing, setPlaying] = useState<string | null>('f1');
  const shown = PRESETS.filter(
    (p) => source === 'all' || (source === 'factory' ? p.factory : !p.factory),
  );
  return (
    <div className="grid max-w-4xl gap-4">
      <PresetSourceTabs
        value={source}
        onChange={setSource}
        factoryLabel="TONE3000 factory"
        counts={{
          all: PRESETS.length,
          factory: PRESETS.filter((p) => p.factory).length,
          imported: PRESETS.filter((p) => !p.factory).length,
        }}
      />
      <PresetCovers
        label="TONE3000 presets"
        covers={shown.map((p) => ({ ...p, playing: p.id === playing }))}
        onOpen={() => {}}
        onPlay={setPlaying}
      />
    </div>
  );
}

/**
 * Imported TONE3000 presets: the plugin's factory presets that Oxidal
 * installs apart from the ones the player imported, as covers with Play.
 */
export const FactoryAndImported: StoryObj = {
  name: 'Factory and imported presets',
  render: () => <Demo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = () => canvas.getByRole('list', { name: 'TONE3000 presets' });
    await expect(within(list()).getAllByRole('listitem')).toHaveLength(10);
    await userEvent.click(canvas.getByRole('radio', { name: 'Imported (2)' }));
    await expect(within(list()).getAllByRole('listitem')).toHaveLength(2);
    await userEvent.click(
      canvas.getByRole('radio', { name: 'TONE3000 factory (8)' }),
    );
    await expect(
      canvas.getByRole('button', { name: 'Playing Bogner Fullstack' }),
    ).toBeVisible();
  },
};
