// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CircleNotch, Trash } from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '../components/ui/dialog';
import { Caption } from '../components/ui/text';
import { folderLabel } from '../lib/folder-path';

/** One file in a folder being deleted, and what still uses it. */
export type FileUse = {
  id: string;
  name: string;
  bytes: number;
  /** What uses it; a file something uses is kept. */
  usedBy: string[];
};

/** Where deleting a folder's files has got to. */
export type FilesReview =
  | { state: 'checking' }
  | {
      state: 'ready';
      files: FileUse[];
      /** Why nothing can be deleted now. */
      blocked?: string | null;
    }
  | { state: 'deleting'; count: number }
  | { state: 'done'; deleted: number; kept: number }
  | { state: 'failed'; message: string };

const size = (bytes: number) =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : bytes >= 1024 ** 2
      ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;

/**
 * Deleting a folder and every file in it, including the folders inside it.
 * The device checks all the files at once against presets, sessions and
 * collections; a file something still uses is kept and named here.
 * @see docs/library.md
 */
export function DeleteFilesDialog({
  folder,
  open,
  review,
  onConfirm,
  onOpenChange,
}: {
  folder: string;
  open: boolean;
  review: FilesReview;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const name = folderLabel(folder);
  const free =
    review.state === 'ready' && !review.blocked
      ? review.files.filter((f) => f.usedBy.length === 0)
      : [];
  const kept =
    review.state === 'ready' ? review.files.filter((f) => f.usedBy.length) : [];
  const busy = review.state === 'checking' || review.state === 'deleting';
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader
          title={
            review.state === 'done'
              ? `Deleted ${files(review.deleted)}`
              : `Delete ${name} and its files?`
          }
        />
        <DialogBody className="grid gap-3">
          {review.state === 'checking' && (
            <p role="status" className="m-0 flex items-center gap-2 text-sm">
              <CircleNotch aria-hidden="true" className="size-4 animate-spin" />
              Checking what uses these files…
            </p>
          )}
          {review.state === 'ready' &&
            (review.blocked ? (
              <p role="alert" className="m-0 text-sm">
                {review.blocked}
              </p>
            ) : (
              <>
                <p className="m-0 text-sm">
                  {free.length
                    ? `${files(free.length)} (${size(free.reduce((n, f) => n + f.bytes, 0))}) will be deleted from this device, with the folders inside ${name}. This cannot be undone.`
                    : 'Every file here is still used, so nothing will be deleted.'}
                </p>
                <Caption className="text-xs">
                  Presets keep their own copy of the files they use, so saved
                  presets still play.
                </Caption>
                {kept.length > 0 && (
                  <div className="grid gap-1">
                    <p className="m-0 text-sm font-semibold">
                      {files(kept.length)} kept, still used:
                    </p>
                    <ul className="m-0 grid max-h-40 gap-1 overflow-y-auto pl-4 text-sm">
                      {kept.map((f) => (
                        <li key={f.id}>
                          {f.name}
                          <Caption as="span" className="text-xs">
                            {' '}
                            · {f.usedBy.join(', ')}
                          </Caption>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            ))}
          {review.state === 'deleting' && (
            <p role="status" className="m-0 flex items-center gap-2 text-sm">
              <CircleNotch aria-hidden="true" className="size-4 animate-spin" />
              Deleting {files(review.count)}…
            </p>
          )}
          {review.state === 'done' && (
            <p role="status" className="m-0 text-sm">
              {review.kept
                ? `${files(review.kept)} kept because something still uses ${review.kept === 1 ? 'it' : 'them'}.`
                : `${name} is empty and gone.`}
            </p>
          )}
          {review.state === 'failed' && (
            <p role="alert" className="m-0 text-sm">
              {review.message}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          {review.state === 'ready' && free.length > 0 ? (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={onConfirm}>
                <Trash /> Delete {files(free.length)}
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
