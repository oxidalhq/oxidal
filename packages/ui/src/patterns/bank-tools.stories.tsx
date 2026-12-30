// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { Caption } from '../components/ui/text';
import { BankPlanning } from './bank-planning';
import { BankTools } from './bank-tools';
import { StageBank } from './stage-bank';

const meta = {
  title: 'Focus/Library/Bank tools',
  component: BankTools,
  parameters: { layout: 'padded' },
  args: {
    tools: [
      {
        id: 'order',
        label: 'What loads first',
        content: (
          <BankPlanning
            whole={false}
            outside={[]}
            onLibrary={() => {}}
            readOrder={async () => ({ songs: [], current: 'Slow Blues' })}
            disabled={false}
            guide={false}
            onGuide={() => {}}
            onUpcoming={() => {}}
            report="4 to prepare · 27 outside this plan · 1.33 ms per block"
          />
        ),
      },
      {
        id: 'levels',
        label: 'Compare levels',
        content: (
          <Caption>
            How loud each preset measured, from readings already saved. Nothing
            is changed.
          </Caption>
        ),
      },
      {
        id: 'stage',
        label: 'Stage 32 set',
        content: (
          <StageBank
            disabled={false}
            add={async () => true}
            read={async () => [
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
                    entry: 'kept',
                    revision: 'clean',
                  },
                ],
              },
            ]}
          />
        ),
      },
    ],
  },
} satisfies Meta<typeof BankTools>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

/** One at a time: opening the next closes the last, and pressing it again closes it. */
export const OneAtATime: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const order = canvas.getByRole('button', { name: 'What loads first' });
    const stage = canvas.getByRole('button', { name: 'Stage 32 set' });
    await userEvent.click(order);
    await expect(
      canvas.getByRole('region', { name: 'What loads first' }),
    ).toBeVisible();
    await userEvent.click(stage);
    await expect(order).toHaveAttribute('aria-expanded', 'false');
    await expect(canvas.getAllByRole('region')).toHaveLength(1);
    await expect(
      await canvas.findByRole('button', { name: 'Add page 1 (1)' }),
    ).toBeEnabled();
    await userEvent.click(stage);
    await expect(canvas.queryByRole('region')).toBeNull();
    await userEvent.click(stage);
  },
};

export const LoadOrder: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'What loads first' }),
    );
  },
};
