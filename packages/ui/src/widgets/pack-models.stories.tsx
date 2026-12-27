// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';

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

const open = async (canvasElement: HTMLElement) => {
  await userEvent.click(
    within(canvasElement).getByRole('button', { name: /^Model / }),
  );
  return within(
    await screen.findByRole('dialog', { name: 'Models in this tone' }),
  );
};

export const OneOfThree: StoryObj = {
  name: 'One of three on the device',
  render: () => <Example start={TONE} />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    let list = await open(canvasElement);
    await expect(list.getByText('1 on this device')).toBeVisible();
    await userEvent.click(list.getByRole('button', { name: /Drive 6/ }));
    // Choosing closes the list, and the row then names the new model.
    await expect(
      await c.findByRole('button', { name: /^Model .*Drive 6/ }),
    ).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    list = await open(canvasElement);
    await expect(
      list.getByRole('button', { name: /Drive 6.*Playing/ }),
    ).toHaveAttribute('aria-current', 'true');
    await expect(list.getByText('2 on this device')).toBeVisible();
  },
};

export const EightModels: StoryObj = {
  name: 'Eight models',
  render: () => <Example start={BIG} />,
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByRole('button', { name: /^Model / });
    const height = row.getBoundingClientRect().height;
    const list = await open(canvasElement);
    await expect(list.getAllByRole('listitem')).toHaveLength(8);
    await expect(row.getBoundingClientRect().height).toBe(height);
    await expect(
      list.getByRole('button', { name: /Vibrato B.*Playing/ }),
    ).toBeVisible();
  },
};

export const Getting: StoryObj = {
  name: 'Downloading a model',
  render: () => <Example start={TONE} slow />,
  play: async ({ canvasElement }) => {
    let list = await open(canvasElement);
    await userEvent.click(list.getByRole('button', { name: /Drive 9/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await expect(within(canvasElement).getByText('Getting…')).toBeVisible();
    list = await open(canvasElement);
    await expect(list.getByRole('button', { name: /Drive 6/ })).toBeDisabled();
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
