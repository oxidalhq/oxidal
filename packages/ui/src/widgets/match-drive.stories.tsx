// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, within } from 'storybook/test';

import type { Drive } from '../lib/drive';
import { MatchDrive } from './match-drive';

const amp: Drive = {
  on: false,
  recorded: 13.4,
  level: 12,
  known: false,
  several: false,
};

function Row({ drive, locked }: { drive: Drive; locked?: boolean }) {
  const [now, setNow] = useState(drive);
  return (
    <div className="mx-auto max-w-sm p-4">
      <MatchDrive
        name="Studio amp"
        drive={now}
        locked={locked}
        onChange={(on) =>
          setNow((d) => ({
            ...d,
            on,
            level: (on && d.newer) || d.level,
            newer: on ? undefined : d.newer,
          }))
        }
      />
    </div>
  );
}

const meta = {
  title: 'Widgets/Match original drive',
  component: Row,
  args: { drive: amp },
} satisfies Meta<typeof Row>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Off until the player turns it on. */
export const Off: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const c = within(canvasElement);
    const control = c.getByRole('switch', {
      name: 'Match original drive · Studio amp',
    });
    await expect(control).not.toBeChecked();
    await userEvent.click(control);
    await expect(control).toBeChecked();
    await expect(c.getByText(/−1\.4 dB into this capture/)).toBeVisible();
  },
};
/** No interface level yet, so the usual +12 dBu is assumed. */
export const OnWithoutALevel: Story = {
  args: { drive: { ...amp, on: true, trim: -3.5 } },
};
/** The interface level is known and the guitar has no trim. */
export const OnAndMeasured: Story = {
  args: { drive: { ...amp, on: true, known: true, level: 10.2 } },
};
/** The level in Settings changed after this preset turned it on. */
export const NewerLevel: Story = {
  args: { drive: { ...amp, on: true, known: true, newer: 10.2 } },
  play: async ({ canvasElement, userEvent }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole('button', { name: 'Use +10.2 dBu' }));
    await expect(c.getByText(/−3\.2 dB into this capture/)).toBeVisible();
    await expect(c.queryByRole('button')).toBeNull();
  },
};
/** The file does not store the level, so there is nothing to match. */
export const NoStoredLevel: Story = {
  args: { drive: { ...amp, recorded: undefined } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('switch')).toBeDisabled();
  },
};
/** Several captures were balanced against each other, so it stays off. */
export const SeveralCaptures: Story = {
  args: { drive: { ...amp, several: true } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('switch')).toBeDisabled();
  },
};
/** An older preset that has it on can still turn it off. */
export const OnWithoutAnEffect: Story = {
  args: { drive: { ...amp, on: true, recorded: undefined, several: true } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('switch')).toBeEnabled();
  },
};
export const Changing: Story = { args: { locked: true } };
