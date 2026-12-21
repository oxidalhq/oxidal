// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import {
  EvenOutDemo,
  LevelMatchDemo,
  SoundCheckDemo,
} from './guitar-tools.demo';

/** Guitars: what to fix next, level match one preset, even out all of them. */
const meta: Meta = {
  id: 'patterns-guitar-tools',
  title: 'Classic/Device/Guitar tools',
  parameters: { layout: 'padded' },
};
export default meta;

export const FixNext: StoryObj = {
  name: 'Sound check, fix next',
  render: () => <SoundCheckDemo />,
};

export const MatchOne: StoryObj = {
  name: 'Level match a preset',
  render: () => <LevelMatchDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Start listening' }),
    );
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Keep' }, { timeout: 12000 }),
    );
    await expect(await canvas.findByText(/Output level kept/)).toBeVisible();
  },
};

export const EvenAll: StoryObj = {
  name: 'Even out all presets',
  render: () => <EvenOutDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/Loudest to quietest: 9\.5 dB/),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Even out 8 new or changed' }),
    );
    await expect(
      await canvas.findByText(
        /Loudest to quietest: 0\.4 dB/,
        {},
        { timeout: 4000 },
      ),
    ).toBeVisible();
  },
};
