// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

import { RigFocus } from './rig-workspace';

const meta: Meta = {
  id: 'rig-layouts-rig-focus',
  title: 'Focus/Rig/Signal path',
  parameters: { layout: 'fullscreen' },
  render: () => <RigFocus />,
};
export default meta;
type Story = StoryObj;
export const Interactive: Story = {};
export const LongChain: Story = {
  render: () => <RigFocus example="long" />,
};
export const Tablet: Story = { globals: { viewport: { value: 'boox' } } };
export const Phone: Story = { globals: { viewport: { value: 'iphone16' } } };
export const RestoreCapture: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: /^NAM Tweed 57\b/ }),
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Swap NAM' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Brit 800' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    await expect(
      canvas.getByRole('button', { name: /^NAM Tweed 57\b/ }),
    ).toHaveAttribute('aria-pressed', 'true');
  },
};

export const PluginCredits: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: /LittleFly.*brummer10/ }),
    );
    const editor = canvas.getByRole('region', { name: 'Block editor' });
    await expect(editor).toHaveTextContent('brummer10');
    await userEvent.click(canvas.getByRole('button', { name: 'Swap LV2' }));
    const chooser = canvas.getByRole('dialog', { name: 'Swap gear' });
    for (const maker of chooser.querySelectorAll('.rf-maker')) {
      await expect(maker.getBoundingClientRect().right).toBeLessThanOrEqual(
        chooser.getBoundingClientRect().right + 1,
      );
    }
    await userEvent.click(canvas.getByRole('button', { name: /Fuzz/ }));
    for (const name of ['Drive', 'Tone', 'Level'])
      await expect(canvas.getByRole('slider', { name })).toBeVisible();
    await expect(
      within(editor).getByRole('img', { name: 'Oxidal' }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    await expect(editor).toHaveTextContent('brummer10');
    await expect(
      canvas.getByRole('slider', { name: 'Volume' }),
    ).toHaveAttribute('aria-valuenow', '0.5');
  },
};
