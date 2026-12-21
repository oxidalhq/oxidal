// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { BankLevelsPanel } from './bank-levels';

export default {
  id: 'patterns-bank-levels',
  title: 'Focus/Stage/Bank levels',
  component: BankLevelsPanel,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof BankLevelsPanel>;

export const MeasuredScenes: StoryObj<typeof BankLevelsPanel> = {
  args: {
    sounds: [
      {
        key: 'clean',
        name: 'Blue Hammer · Thick',
        lufs: -22.5,
        offset_db: -2.5,
      },
      {
        key: 'solo',
        name: 'Beefy Blues Stack Dual · Lead',
        lufs: -26.0,
        offset_db: 2.5,
      },
    ],
    missing: ['Glass'],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/1.5 dB louder/)).toBeVisible();
    await userEvent.selectOptions(
      canvas.getByLabelText('Compare with'),
      'solo',
    );
    await expect(canvas.getByText(/1.5 dB quieter/)).toBeVisible();
  },
};
