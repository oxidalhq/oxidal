// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

import { CompareScenes } from '../../web/src/CompareScenes';
const meta = {
  title: 'Focus/Rig/Compare scenes',
  component: CompareScenes,
} satisfies Meta<typeof CompareScenes>;
export default meta;
export const Differences: StoryObj<typeof meta> = {
  args: {
    close: () => {},
    active: 'Clean',
    scenes: ['Clean', 'Push', 'Lead'].map((name, i) => ({
      name,
      id: name,
      gains: [{ node: 'Blend', port: 0, value: 1 - i * 0.1 }],
      bypass: [{ node: 'Drive', value: i === 0 }],
      controls: [{ node: 'Echo', symbol: 'mix', value: i * 12 }],
    })),
  },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByText('3 differences')).toBeVisible();
  },
};
