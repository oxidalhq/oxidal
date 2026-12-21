// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

import { CaptureEngineRow } from './engine-settings';
import { SettingGroup } from './settings-page';

/**
 * Settings › Running engine: the engine that runs A2 captures, as the
 * installed native adapter reports it. Read-only.
 */
const meta: Meta = {
  id: 'patterns-capture-engine',
  title: 'Classic/Screens/Capture engine',
  parameters: { layout: 'padded' },
};
export default meta;

const Shown = ({ engine }: Parameters<typeof CaptureEngineRow>[0]) => (
  <div className="max-w-xl">
    <SettingGroup title="Running engine">
      <CaptureEngineRow engine={engine} />
    </SettingGroup>
  </div>
);

export const Fast: StoryObj = {
  name: 'Fast A2 engine',
  render: () => (
    <Shown engine={{ fast: true, comparison: false, release: 'v0.0.14' }} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Fast A2 engine',
    );
    await expect(
      canvas.getByText(/Runs A2-Lite and A2-Full captures/),
    ).toBeVisible();
  },
};

export const Comparison: StoryObj = {
  name: 'Standard engine for comparison',
  render: () => (
    <Shown engine={{ fast: false, comparison: true, release: 'v0.0.14' }} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Standard engine',
    );
    await expect(
      canvas.getByText(/Using the standard engine for comparison/),
    ).toBeVisible();
  },
};

export const Unknown: StoryObj = {
  name: 'Not reported yet',
  render: () => <Shown engine={null} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Unknown',
    );
  },
};
