// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { CanvasNoteList } from './canvas-note-list';

/**
 * Canvas notes in the Tree view: the Tree has no room on its canvas for
 * notes, so a button lists them to read. Moving and editing happen on the
 * Map.
 */
const meta: Meta = {
  id: 'widgets-canvas-note-list',
  title: 'Shared/Widgets/Canvas note list',
};
export default meta;

export const InTree: StoryObj = {
  render: () => (
    <div className="p-6">
      <CanvasNoteList
        onShowMap={() => {}}
        notes={[
          {
            id: 'a',
            text: '**Bridge:** kick the delay on and back the gain off __a notch__.',
            tone: 'paper',
            x: 0,
            y: 0,
          },
          {
            id: 'b',
            text: 'Mids at 2 o’clock in small rooms.',
            tone: 'sage',
            x: 0,
            y: 0,
            perform: true,
          },
          {
            id: 'c',
            text: 'G           D\nWalking down to the water',
            tone: 'rose',
            x: 0,
            y: 0,
            fixed: true,
          },
        ]}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Notes · 3' }));
    const list = await within(document.body).findByRole('dialog', {
      name: 'Canvas notes',
    });
    await expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    await expect(
      within(list).getByRole('listitem', { name: /Bridge: kick the delay/ }),
    ).toBeVisible();
    await expect(
      within(list).getByRole('button', { name: /Show on Map/ }),
    ).toBeVisible();
  },
};
