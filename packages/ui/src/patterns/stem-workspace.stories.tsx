// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { StemWorkspaceDemo } from './stem-workspace.demo';

/**
 * Library › Stems › a song: split it on the device, shape a mix from the
 * stems while they play, and save it as a backing track.
 */
const meta: Meta = {
  id: 'patterns-stems',
  title: 'Classic/Rehearsal/Stems',
  parameters: { layout: 'padded' },
};
export default meta;

export const SplitAndMix: StoryObj = {
  name: 'Split a song, then save a mix',
  render: () => <StemWorkspaceDemo split={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Split into stems' }),
    );
    await waitFor(
      () =>
        expect(
          canvas.getByText('6 stems · split on this device'),
        ).toBeVisible(),
      { timeout: 4000 },
    );
    await userEvent.click(
      canvas.getByRole('radio', { name: 'Drums and bass' }),
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    await expect(canvas.getByRole('button', { name: 'Redo' })).toBeEnabled();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Save as backing track' }),
    );
    await expect(canvas.getByText('No guitar, for the gig')).toBeVisible();
  },
};

export const Mixing: StoryObj = {
  name: 'A song with stems',
  render: () => <StemWorkspaceDemo />,
};

/** A split keeps to one core while a preset plays, and waits when it must. */
export const SplitWaiting: StoryObj = {
  name: 'Splitting waits for the sound',
  render: () => <StemWorkspaceDemo waiting />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Your sound needs the processor right now',
    );
  },
};
