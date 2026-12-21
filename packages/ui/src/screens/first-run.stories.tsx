// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { FirstRun } from '../patterns/first-run';

/** The first time Oxidal opens: five steps, Wi-Fi first. */
const meta: Meta = {
  id: 'screens-first-run',
  title: 'Focus/Screens/First run',
  parameters: { layout: 'fullscreen' },
};
export default meta;

export const FiveSteps: StoryObj<typeof FirstRun> = {
  name: 'Five steps to a first sound',
  args: { onStep: fn(), onDone: fn() },
  render: (args) => (
    <main className="px-page">
      <FirstRun {...args} />
    </main>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Set up your rig.' }),
    ).toBeVisible();
    await expect(
      canvas.getAllByRole('button', { name: /^Open:/ }),
    ).toHaveLength(5);
    await userEvent.click(
      canvas.getByRole('button', { name: /^Open: Put Oxidal on your Wi-Fi/ }),
    );
    await expect(args.onStep).toHaveBeenCalledWith('settings/connections');
    await userEvent.click(canvas.getByRole('button', { name: 'Go to Rig' }));
    await expect(args.onDone).toHaveBeenCalledOnce();
  },
};
