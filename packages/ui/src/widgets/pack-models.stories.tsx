// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';

import { type PackModel, PackModels } from './pack-models';

const meta: Meta = {
  title: 'Shared/Widgets/Models in a tone',
  parameters: { layout: 'padded' },
};
export default meta;

const TONE: PackModel[] = [
  {
    id: '1',
    name: 'Fortin TS-9 · Drive 3',
    detail: 'A2 · Standard',
    onDevice: true,
    playing: true,
  },
  {
    id: '2',
    name: 'Fortin TS-9 · Drive 6',
    detail: 'A2 · Standard',
    onDevice: false,
  },
  {
    id: '3',
    name: 'Fortin TS-9 · Drive 9',
    detail: 'A2 · Standard',
    onDevice: false,
  },
];

const BIG: PackModel[] = Array.from({ length: 8 }, (_, i) => ({
  id: String(i + 1),
  name: `JC-120 · ${['Clean', 'Chorus', 'Vibrato', 'Bright'][i % 4]} ${i < 4 ? 'A' : 'B'}`,
  detail: i % 2 ? 'A2 · Lite' : 'A2 · Standard',
  onDevice: i === 0 || i === 6,
  playing: i === 6,
}));

/** Plays on-device models at once; others download first. */
function Example({ start, slow }: { start: PackModel[]; slow?: boolean }) {
  const [models, setModels] = useState(start);
  const [getting, setGetting] = useState<string>();
  const play = (id: string) =>
    setModels((all) => all.map((m) => ({ ...m, playing: m.id === id })));
  return (
    <div className="max-w-md">
      <PackModels
        models={models}
        getting={getting}
        onPlay={play}
        onGet={(id) => {
          setGetting(id);
          if (slow) return;
          setTimeout(() => {
            setModels((all) =>
              all.map((m) =>
                m.id === id
                  ? { ...m, onDevice: true, playing: true }
                  : { ...m, playing: false },
              ),
            );
            setGetting(undefined);
          }, 600);
        }}
      />
    </div>
  );
}

export const OneOfThree: StoryObj = {
  name: 'One of three on the device',
  render: () => <Example start={TONE} />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.getByText('1 on this device')).toBeVisible();
    await userEvent.click(c.getByRole('button', { name: /Drive 6/ }));
    await expect(
      await c.findByRole('button', { name: /Drive 6.*Playing/ }),
    ).toHaveAttribute('aria-current', 'true');
    await expect(c.getByText('2 on this device')).toBeVisible();
  },
};

export const EightModels: StoryObj = {
  name: 'Eight models, folded',
  render: () => <Example start={BIG} />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    // Six rows, plus the playing seventh kept in view.
    await expect(c.getAllByRole('listitem')).toHaveLength(7);
    await userEvent.click(c.getByRole('button', { name: 'Show all 8' }));
    await expect(c.getAllByRole('listitem')).toHaveLength(8);
  },
};

export const Getting: StoryObj = {
  name: 'Downloading a model',
  render: () => <Example start={TONE} slow />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole('button', { name: /Drive 9/ }));
    await expect(c.getByText('Getting…')).toBeVisible();
    await expect(c.getByRole('button', { name: /Drive 6/ })).toBeDisabled();
  },
};

export const Offline: StoryObj = {
  name: 'TONE3000 out of reach',
  render: () => (
    <div className="max-w-md">
      <PackModels
        models={TONE.filter((m) => m.onDevice)}
        note="Only the models on this device are listed. Connect to the internet and sign in to TONE3000 to get the others."
        onPlay={fn()}
      />
    </div>
  ),
};
