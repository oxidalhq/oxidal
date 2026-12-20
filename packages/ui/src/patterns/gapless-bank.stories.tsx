import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { GaplessBank, type GaplessEntry } from './gapless-bank';

export default {
  id: 'patterns-gapless-bank',
  title: 'Focus/Stage/Gapless Bank',
  parameters: { layout: 'padded' },
} satisfies Meta;

const entries: GaplessEntry[] = [
  {
    id: 'beefy',
    name: 'Beefy Blues Stack Dual',
    scene: 'Lead',
    binding: 'A',
    state: 'ready',
  },
  {
    id: 'blue',
    name: 'Blue Hammer',
    scene: 'Blues',
    binding: 'B',
    state: 'playing',
  },
  { id: 'glass', name: 'Glass', scene: 'Clean', binding: 'C', state: 'ready' },
  { id: 'metal', name: 'Heavy Cabinet Lab', binding: 'D', state: 'ready' },
];
function LiveBank({ rows }: { rows: GaplessEntry[] }) {
  const [playing, setPlaying] = useState('blue');
  return (
    <GaplessBank
      entries={rows.map((row) =>
        row.state === 'ready' || row.state === 'playing'
          ? { ...row, state: row.id === playing ? 'playing' : 'ready' }
          : row,
      )}
      nextSong="Slow Blues"
      onRecall={setPlaying}
    />
  );
}

export const FourRigs: StoryObj = {
  render: () => <LiveBank rows={entries} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: /A Beefy Blues Stack Dual/ }),
    );
    await expect(
      canvas.getByRole('button', {
        name: /A Beefy Blues Stack Dual Lead Playing/,
      }),
    ).toBeDisabled();
    await expect(
      canvas.getByRole('button', { name: /B Blue Hammer Blues Ready/ }),
    ).toBeEnabled();
    await userEvent.click(canvas.getByRole('button', { name: /Gapless Bank/ }));
    await expect(canvas.queryByText('Blue Hammer')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: /Gapless Bank/ }));
  },
};

export const Preparing: StoryObj = {
  render: () => (
    <LiveBank
      rows={[
        ...entries,
        { id: 'haze', name: 'Swell', state: 'preparing' },
        {
          id: 'dawn',
          name: 'Ambient swells with a spacious dual amplifier clean sound',
          state: 'waiting',
          reason: 'Waiting for memory',
        },
        {
          id: 'dry',
          name: 'Acoustic',
          state: 'failed',
          reason: 'Missing cabinet model',
        },
        { id: 'organ', name: 'Octaves', scene: 'Church', state: 'ready' },
        { id: 'lab', name: 'Rehearsal', state: 'ready' },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Next bank page' }),
    );
    await expect(
      canvas.getByRole('button', { name: /Waiting for memory/ }),
    ).toBeDisabled();
    await expect(
      canvas.getByRole('button', { name: /Missing cabinet model/ }),
    ).toBeDisabled();
    await expect(
      canvas.getByRole('button', { name: /Swell Preparing/ }),
    ).toBeDisabled();
    const search = canvas.getByRole('searchbox');
    await userEvent.type(search, 'Church');
    await expect(
      canvas.getByRole('button', { name: /Octaves Church/ }),
    ).toBeVisible();
    await userEvent.clear(search);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Next bank page' }),
    );
  },
};

export const Empty: StoryObj = {
  render: () => <LiveBank rows={[]} />,
};
