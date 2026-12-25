// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { StageBank } from './stage-bank';

const meta = {
  title: 'Focus/Library/Stage 32',
  component: StageBank,
  parameters: { layout: 'padded' },
  args: {
    disabled: false,
    read: async () => [
      {
        title: 'Blues to metal',
        slots: [
          {
            name: 'Beefy Blues Stack · Brutal',
            opening: 'Glass Clean',
            down: true,
            ambiguous: false,
            revision: 'blues',
            quality: 'Full · 2×',
          },
          {
            name: 'Velvet Hollow',
            opening: 'Warm',
            down: false,
            ambiguous: false,
            entry: 'pinned',
            revision: 'clean',
            quality: 'Lite · 2×',
          },
          {
            name: 'Vocal Lead',
            opening: 'Lead',
            down: false,
            ambiguous: true,
          },
          {
            name: 'Punch Channel',
            opening: 'Blue',
            down: false,
            ambiguous: false,
          },
        ],
      },
    ],
    add: async () => true,
  },
} satisfies Meta<typeof StageBank>;
export default meta;
type Story = StoryObj<typeof meta>;
export const FirstPage: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: /Stage 32/ }));
    await expect(
      await canvas.findByRole('button', { name: 'Add page 1 (1)' }),
    ).toBeEnabled();
    await expect(
      canvas.getByText(/Glass Clean · Down 1 semitone/),
    ).toBeVisible();
    await expect(canvas.getByText(/Saved Full · 2×/)).toBeVisible();
    await expect(canvas.getByText(/Saved Lite · 2×/)).toBeVisible();
    await expect(canvas.getByText('Check versions')).toBeVisible();
    await expect(canvas.getByText('Needs setup')).toBeVisible();
    await expect(canvas.getByText(/Oxidal pedals/)).toBeVisible();
    await expect(canvas.getByText(/48 kHz and 128 frames/)).toBeVisible();
    await expect(canvas.getByText('Vocal Lead')).toBeVisible();
  },
};
