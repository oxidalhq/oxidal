// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { PerformButton } from '../patterns/rig-top-bar';
import { BackingCue } from './backing-cue';

/** The backing mix linked to a preset: a quiet header button, or a list row. */
const meta = {
  title: 'Shared/Widgets/Backing cue',
  component: BackingCue,
  parameters: { layout: 'centered' },
  args: { title: 'Slow ballad (no guitar)', onCue: fn() },
} satisfies Meta<typeof BackingCue>;
export default meta;
type Story = StoryObj<typeof meta>;

/** In the Rig header, beside Gig Mode. The name is in its tooltip. */
export const Header: Story = {
  args: { compact: true },
  render: (args) => (
    <div className="flex items-center gap-1">
      <BackingCue {...args} />
      <PerformButton
        size="xs"
        variant="ghost"
        label="Gig Mode"
        caption="Gig Mode"
        onPerform={() => {}}
      />
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', {
        name: 'Cue backing: Slow ballad (no guitar)',
      }),
    );
    await expect(args.onCue).toHaveBeenCalledOnce();
  },
};

/** The linked mix was removed from the device. */
export const HeaderUnavailable: Story = {
  args: { compact: true, available: false },
};

/** In a set list or on the preset pads, where there is room for the name. */
export const Row: Story = {
  render: (args) => (
    <div className="w-[min(28rem,90vw)]">
      <BackingCue {...args} />
    </div>
  ),
};

/** The player holds the mix already. */
export const RowCued: Story = { ...Row, args: { cued: true } };

export const RowError: Story = {
  ...Row,
  args: { error: 'This backing mix is no longer available.' },
};
