// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { folderRemovalPreview, removeFolderFiles } from '../../api';
import { DeleteFolderFiles } from './DeleteFolderFiles';

vi.mock('../../api', () => ({
  folderRemovalPreview: vi.fn(),
  removeFolderFiles: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const file = (id: string, protectedBy: string[] = []) => ({
  id,
  name: `${id}.wav`,
  format: 'ir',
  bytes: 1024 * 1024,
  protected_by: protectedBy,
});

it('checks a folder once, keeps the file still used and deletes the rest', async () => {
  vi.mocked(folderRemovalPreview).mockResolvedValue({
    path: 'Cabinet IRs/Studio 4x12',
    files: [file('a'), file('b'), file('used', ['Current audio session'])],
    token: 'preview',
    blocked: null,
  } as never);
  vi.mocked(removeFolderFiles).mockResolvedValue({
    deleted: 2,
    kept: 1,
    cleanup_pending: false,
  } as never);
  const onDeleted = vi.fn();
  render(
    <DeleteFolderFiles
      path="Cabinet IRs/Studio 4x12"
      onClose={vi.fn()}
      onDeleted={onDeleted}
    />,
  );
  expect(
    await screen.findByText(/2 files \(2\.0 MB\) will be deleted/),
  ).toBeInTheDocument();
  expect(screen.getByText('used.wav')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Delete 2 files' }));
  await waitFor(() =>
    expect(removeFolderFiles).toHaveBeenCalledWith(
      'Cabinet IRs/Studio 4x12',
      'preview',
    ),
  );
  expect(
    await screen.findByRole('heading', { name: 'Deleted 2 files' }),
  ).toBeInTheDocument();
  expect(onDeleted).toHaveBeenCalled();
});

it('deletes nothing when the device cannot check the files', async () => {
  vi.mocked(folderRemovalPreview).mockResolvedValue({
    path: 'Pack',
    files: [file('a')],
    token: 'preview',
    blocked: 'Model references could not be checked. Keep these files for now.',
  } as never);
  render(
    <DeleteFolderFiles path="Pack" onClose={vi.fn()} onDeleted={vi.fn()} />,
  );
  expect(await screen.findByText(/could not be checked/)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /^Delete \d/ }),
  ).not.toBeInTheDocument();
});
