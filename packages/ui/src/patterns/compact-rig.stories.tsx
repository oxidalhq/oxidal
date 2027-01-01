// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { CompactRig } from './compact-rig';

const meta = {
  title: 'Focus/Rig/Phone readings',
  component: CompactRig,
  args: {
    className: 'inset-x-2 top-2',
    input: [-18.2],
    output: [-9.4],
    cpu: 31,
    dsp: 42,
    guitar: fn(),
    processing: fn(),
    levels: fn(),
  },
  decorators: [
    (Story) => (
      <div className="relative h-32 w-full max-w-[26rem]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CompactRig>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Readings: Story = {};

/** The same switch picks a scene, then goes back to rigs. */
export const FootswitchHint: Story = {
  args: { notice: { text: 'Press C again for rigs' } },
};

/** A tap opens the page that fixes it. */
export const MidiNotConnected: Story = {
  args: { notice: { text: 'MIDI not connected', onFix: fn() } },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'MIDI not connected' }),
    );
    await expect(args.notice!.onFix).toHaveBeenCalled();
  },
};
