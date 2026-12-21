// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneSample } from './rig-samples.demo';

/**
 * Phone: scene chips pinned above a bottom sheet, chain scrolls sideways. Design samples with fixed example data; nothing is saved.
 */
const meta: Meta = {
  title: 'Archive/Rig layouts/Layout E - Phone',
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj;

/** Phone frame with a bottom sheet. */
export const Phone: Story = { render: () => <PhoneSample /> };
