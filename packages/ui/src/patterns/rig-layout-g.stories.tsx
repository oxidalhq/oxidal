// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';

import { ChainEditSample } from './rig-song.demo';

/**
 * Add a block anywhere, move, duplicate, bypass, delete, or make two blocks parallel, from a toolbar on the selected block. Design samples with fixed example data; nothing is saved.
 */
const meta: Meta = {
  title: 'Archive/Rig layouts/Layout G - Chain editing',
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj;

/** Tap a block for its actions; tap + to add a block. */
export const Editing: Story = { render: () => <ChainEditSample /> };
