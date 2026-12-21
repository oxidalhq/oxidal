// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Library › Tones and IRs › Folders › Delete folder and files: one check on
 * the device for every file in the folder and the folders inside it, then
 * one confirmed deletion. Files something still uses are kept.
 * @see docs/library.md
 */
import { useEffect, useState } from 'react';

import {
  DeleteFilesDialog,
  type FilesReview,
} from '@oxidal/design-system/patterns/delete-files-dialog';

import { folderRemovalPreview, removeFolderFiles } from '../../api';
import { friendlyError } from '../../lib/friendlyError';

export function DeleteFolderFiles({
  path,
  onClose,
  onDeleted,
}: {
  path: string;
  onClose: () => void;
  /** Files were deleted; show the library as it is now. */
  onDeleted: () => void;
}) {
  const [review, setReview] = useState<FilesReview>({ state: 'checking' });
  const [token, setToken] = useState('');
  useEffect(() => {
    let alive = true;
    folderRemovalPreview(path).then(
      (preview) => {
        if (!alive) return;
        setToken(preview.token);
        setReview({
          state: 'ready',
          blocked: preview.blocked,
          files: preview.files.map((file) => ({
            id: file.id,
            name: file.name,
            bytes: file.bytes,
            usedBy: file.protected_by,
          })),
        });
      },
      (cause: unknown) =>
        alive &&
        setReview({
          state: 'failed',
          message: friendlyError(cause, 'check these files'),
        }),
    );
    return () => {
      alive = false;
    };
  }, [path]);
  async function confirm() {
    if (review.state !== 'ready') return;
    setReview({
      state: 'deleting',
      count: review.files.filter((f) => !f.usedBy.length).length,
    });
    try {
      const result = await removeFolderFiles(path, token);
      setReview({ state: 'done', deleted: result.deleted, kept: result.kept });
      onDeleted();
    } catch (cause) {
      setReview({
        state: 'failed',
        message: friendlyError(cause, 'delete these files'),
      });
      onDeleted();
    }
  }
  return (
    <DeleteFilesDialog
      folder={path}
      open
      review={review}
      onConfirm={() => void confirm()}
      onOpenChange={(open) => !open && onClose()}
    />
  );
}
