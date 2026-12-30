// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';

import { BankPreparation } from './bank-preparation';

const PLANNED = [
  'Blue Hammer',
  'Caught Moments',
  'My ambient rig',
  'Friday rehearsal',
];

/**
 * The bank's own actions in the Library. Loading the bank restarts audio;
 * evening out on its own never does. Levels are measured before a load
 * because new levels change the loudness of a rig that is already playing.
 */
const meta = {
  id: 'patterns-bank-preparation',
  title: 'Shared/Patterns/Bank preparation',
  component: BankPreparation,
  args: {
    disabled: false,
    canPrepare: true,
    planned: PLANNED,
    loads: { count: 5, total: 32 },
    onConfirm: fn(),
    onWhole: fn(),
  },
  decorators: [
    (Story) => (
      <div className="flex flex-wrap gap-2 p-page">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof BankPreparation>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Start: Story = {};

/** Only part of the bank loads: the dialog says how much, and how to load all. */
export const ConfirmPart: Story = {
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const open = within(canvasElement).getByRole('button', {
      name: 'Prepare & restart audio…',
    });
    await userEvent.click(open);
    const dialog = within(await page.findByRole('dialog'));
    await expect(
      dialog.getByText(/Loads 5 of the 32 presets in this bank/),
    ).toHaveTextContent('Prepare whole bank');
    await userEvent.click(
      dialog.getByRole('checkbox', {
        name: 'Even out levels before restarting',
      }),
    );
    await userEvent.click(
      dialog.getByRole('button', { name: 'Prepare & restart' }),
    );
    await expect(args.onConfirm).toHaveBeenLastCalledWith('prepare');
    // Leave it open to look at.
    await userEvent.click(open);
    await page.findByRole('dialog');
  },
};

export const ConfirmWholeBank: Story = {
  render: function Render(args) {
    const [whole, setWhole] = useState(false);
    return (
      <BankPreparation
        {...args}
        whole={whole}
        onWhole={setWhole}
        loads={{ count: whole ? 32 : 5, total: 32 }}
      />
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const whole = canvas.getByRole('button', { name: 'Prepare whole bank' });
    await userEvent.click(whole);
    await expect(whole).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(
      canvas.getByRole('button', { name: 'Prepare & restart audio…' }),
    );
    const dialog = within(await page.findByRole('dialog'));
    await expect(
      dialog.getByText('Loads all 32 presets in this bank.'),
    ).toBeVisible();
  },
};

/** Measuring before a load: the count, and a way to load straight away. */
export const MeasuringBeforeLoad: Story = {
  args: {
    disabled: true,
    status: 'Evening out bank levels · 3 of 119 scenes · Blue Hammer · Lead',
    onLoadNow: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      '3 of 119 scenes',
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Load now without evening out' }),
    );
    await expect(args.onLoadNow).toHaveBeenCalledOnce();
  },
};

/** Evening out on its own loads nothing, so there is nothing to skip to. */
export const MeasuringOnly: Story = {
  args: {
    disabled: true,
    status: 'Evening out bank levels · 3 of 119 scenes · Blue Hammer · Lead',
  },
};

export const NotPrepared: Story = {
  args: {
    error:
      'Could not prepare Gapless Bank. The bank or rig changed. Review the current selection and try again.',
  },
};
