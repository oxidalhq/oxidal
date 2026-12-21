// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';

import { DeleteFilesDialog, type FilesReview } from './delete-files-dialog';

/**
 * Library › Tones and IRs › Folders › Delete › Delete folder and files: the
 * device checks every file at once; files something still uses are kept.
 */
const meta: Meta<typeof DeleteFilesDialog> = {
  id: 'patterns-delete-files-dialog',
  title: 'Classic/Tones/Delete files dialog',
  component: DeleteFilesDialog,
  args: {
    folder: 'Cabinet IRs/Studio 4x12',
    open: true,
    onConfirm: () => {},
    onOpenChange: () => {},
  },
};
export default meta;
type Story = StoryObj<typeof DeleteFilesDialog>;

const files = (n: number, used = 0): FilesReview => ({
  state: 'ready',
  files: Array.from({ length: n }, (_, i) => ({
    id: String(i),
    name: `Studio 4x12 · ${['57', '121', '160'][i % 3]} · take ${i + 1}.wav`,
    bytes: 96 * 1024,
    usedBy: i < used ? ['Current audio session'] : [],
  })),
});

export const Checking: Story = { args: { review: { state: 'checking' } } };
export const ReadyWithOneKept: Story = {
  name: 'Ready, one file kept',
  args: { review: files(383, 1) },
};
export const AllStillUsed: Story = {
  name: 'Every file still used',
  args: { review: files(2, 2) },
};
export const CannotCheck: Story = {
  name: 'Cannot check now',
  args: {
    review: {
      state: 'ready',
      files: [],
      blocked:
        'Some preset model references could not be verified. Keep these files for now.',
    },
  },
};
export const Deleting: Story = {
  args: { review: { state: 'deleting', count: 382 } },
};
export const Done: Story = {
  args: { review: { state: 'done', deleted: 382, kept: 1 } },
};
