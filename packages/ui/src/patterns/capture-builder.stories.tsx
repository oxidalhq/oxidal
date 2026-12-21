// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { CaptureBuilderDemo } from './capture-builder.demo';
import { models } from './capture-builder.fixtures';
export default {
  id: 'patterns-build-a-rig-from-captures',
  title: 'Classic/Tones/Build a rig from captures',
  parameters: { layout: 'padded' },
} satisfies Meta;
export const AssignScenes: StoryObj = {
  render: () => <CaptureBuilderDemo />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(
      c.getByRole('button', { name: 'Build a rig from captures' }),
    );
    await userEvent.type(c.getByLabelText('Rig name'), 'Friday four');
    for (const [i, scene] of ['Clean', 'Crunch', 'Lead', 'Dirt'].entries()) {
      await userEvent.click(
        c.getByRole('button', { name: scene + ' · Choose capture' }),
      );
      await userEvent.click(
        await c.findByRole('button', { name: models[i]!.name }),
      );
    }
    await expect(c.getByRole('button', { name: 'Save rig' })).toBeDisabled();
    await userEvent.selectOptions(c.getByLabelText('Dirt capture type'), 'amp');
    await userEvent.selectOptions(
      c.getByLabelText('Shared cabinet for amp-only scenes'),
      await c.findByRole('option', { name: 'Studio cabinet' }),
    );
    await userEvent.click(c.getByRole('button', { name: 'Save rig' }));
    await expect(
      await c.findByText(/Saved Friday four/, {}, { timeout: 10000 }),
    ).toBeVisible();
  },
};
export const Cancel: StoryObj = {
  render: () => <CaptureBuilderDemo />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(
      c.getByRole('button', { name: 'Build a rig from captures' }),
    );
    await userEvent.click(
      await c.findByRole('button', { name: 'Clean combo' }),
    );
    await userEvent.click(c.getByRole('button', { name: 'Cancel' }));
    await expect(c.queryByText(/^Saved /)).toBeNull();
    await userEvent.click(
      c.getByRole('button', { name: 'Build a rig from captures' }),
    );
    await expect(
      c.getByRole('button', { name: 'Clean · Choose capture' }),
    ).toBeVisible();
  },
};
