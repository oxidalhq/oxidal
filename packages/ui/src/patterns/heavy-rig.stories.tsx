// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { NoticeTray } from '../components/ui/notice-tray';
import { useNotice } from '../components/ui/notices';
import { HEAVY_RIG, heavyRigNotice } from './heavy-rig';

type Props = Parameters<typeof heavyRigNotice>[0];

function HeavyRig(props: Props) {
  useNotice(HEAVY_RIG, heavyRigNotice(props));
  return <NoticeTray placement="inline" />;
}

/**
 * A preset that needs more than the device has. The message comes after a few
 * seconds of late audio and leaves when the sound is steady again. Nothing
 * changes until the button is pressed.
 */
const meta = {
  id: 'focus-experience-heavy-rig',
  title: 'Focus/Experience/Preset too heavy',
  component: HeavyRig,
  parameters: { layout: 'padded' },
  args: { lite: true, protect: false, onLite: fn(), onAudioSetup: fn() },
} satisfies Meta<typeof HeavyRig>;
export default meta;

export const SwitchToLite: StoryObj<typeof meta> = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'This preset is too heavy',
    );
    await expect(args.onLite).not.toHaveBeenCalled();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Switch to Lite' }),
    );
    await expect(args.onLite).toHaveBeenCalledOnce();
  },
};

/** Every capture already plays in Lite. */
export const AlreadyLite: StoryObj<typeof meta> = {
  args: { lite: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Audio settings' }),
    );
    await expect(args.onAudioSetup).toHaveBeenCalledOnce();
  },
};

/** Protect keeps the preset as it is, so there is no button. */
export const ProtectOn: StoryObj<typeof meta> = {
  args: { protect: true, onLite: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Turn off Protect/)).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: 'Switch to Lite' }),
    ).toBeNull();
  },
};

/** The narrowest phone. */
export const Phone: StoryObj<typeof meta> = {
  render: (args) => (
    <div className="w-80 max-w-full">
      <HeavyRig {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const tray = canvasElement.querySelector('[data-slot="notice-tray"]')!;
    await expect(tray.scrollWidth).toBeLessThanOrEqual(tray.clientWidth);
  },
};
