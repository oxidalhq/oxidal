// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  CloudArrowDown,
  Cube,
  FolderOpen,
  UploadSimple,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { StateNotice } from '@oxidal/design-system/components/states';
import { Caption } from '@oxidal/design-system/components/text';
import {
  type FolderCount,
  MoveToFolderDialog,
} from '@oxidal/design-system/patterns/folder-tree';
import { ModelBrowser } from '@oxidal/design-system/patterns/model-browser';

import { AdjustmentDialog } from './AdjustmentDialog';
import {
  editModelFolders,
  type LocalModel,
  localModels,
  modelDownload,
  type ModelFolderEdit,
  modelFolders,
  uploadLocalModel,
} from './api';
import { CaptureRigBuilder } from './features/library/CaptureRigBuilder';
import { DeleteFolderFiles } from './features/library/DeleteFolderFiles';
import { DeleteSoundDialog } from './features/library/DeleteSoundDialog';
import { deviceChoice } from './features/library/deviceChoice';
import { modelFileFormat } from './features/library/importFile';
import { errorDetails, friendlyError } from './lib/friendlyError';
import { LibraryModelPreview } from './LibraryModelPreview';
import { ModelPicker } from './ModelPicker';
import { useWorkspaceState } from './workspaceMemory';

const size = (bytes: number) =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
type ImportState = {
  total: number;
  complete: number;
  imported: number;
  failed: number;
  bytes: number;
  doneBytes: number;
  current: string;
  cancelled: boolean;
  errors: string[];
};

/** Every page of one kind of file on this unit. */
async function everyFile(format: 'nam' | 'ir', signal: AbortSignal) {
  const files: LocalModel[] = [];
  let after: string | null = null;
  do {
    const page = await localModels(after, signal, true, { format, query: '' });
    files.push(...page.data);
    after = page.next ?? null;
  } while (after);
  return files;
}

/**
 * Library › Tones and IRs: every NAM capture and IR on this unit in the same
 * browser as TONE3000, filtered by TONE3000's gear types and by the folders
 * the player arranges. Files are independent of the preset playing.
 * @see docs/library.md
 */
export function ModelLibrary({
  format = 'nam',
  connected,
  onOpenRig = () => {},
}: {
  /** Which kind the TONE3000 download starts on. */
  format?: 'nam' | 'ir';
  connected: boolean;
  onOpenRig?: () => void;
}) {
  const [folder, setFolder] = useWorkspaceState<string | null>(
    'library-tone-folder',
    null,
  );
  const [files, setFiles] = useState<LocalModel[] | null>(null);
  const [error, setError] = useState('');
  const [folders, setFolders] = useState<FolderCount[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [moving, setMoving] = useState<LocalModel | null>(null);
  const [progress, setProgress] = useState<ImportState | null>(null);
  const [importing, setImporting] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const downloadButton = useRef<HTMLButtonElement>(null);
  const [building, setBuilding] = useState(false);
  const [saved, setSaved] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [preview, setPreview] = useState<LocalModel | null>(null);
  const [deleting, setDeleting] = useState<LocalModel | null>(null);
  const [emptying, setEmptying] = useState<string | null>(null);
  const cancel = useRef<AbortController | null>(null);
  const alive = useRef(false);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancel.current?.abort();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      everyFile('nam', controller.signal),
      everyFile('ir', controller.signal),
      modelFolders(undefined, controller.signal),
    ])
      .then(([nam, ir, list]) => {
        setFiles([...nam, ...ir]);
        setFolders(list.folders);
        setError('');
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(friendlyError(cause, 'read your sounds'));
      });
    return () => controller.abort();
  }, [refresh]);
  const byId = (id: string) => files?.find((f) => f.id === id) ?? null;
  /** Applies a folder change, then shows the folders and files as they are. */
  async function arrange(edit: ModelFolderEdit, show?: string | null) {
    setError('');
    try {
      const list = await editModelFolders(edit);
      setFolders(list.folders);
      if (show !== undefined) setFolder(show);
      setRefresh((n) => n + 1);
    } catch (cause) {
      setError(friendlyError(cause, 'change the folders'));
    }
  }
  async function add(files: File[]) {
    if (cancel.current || !connected || files.length === 0) return;
    const controller = new AbortController();
    cancel.current = controller;
    setImportOpen(false);
    setImporting(true);
    const state: ImportState = {
      total: files.length,
      complete: 0,
      imported: 0,
      failed: 0,
      bytes: files.reduce((sum, f) => sum + f.size, 0),
      doneBytes: 0,
      current: '',
      cancelled: false,
      errors: [],
    };
    const publish = () => {
      if (alive.current) setProgress({ ...state, errors: [...state.errors] });
    };
    try {
      for (const file of files) {
        if (controller.signal.aborted || !alive.current) break;
        state.current = file.webkitRelativePath || file.name;
        publish();
        try {
          modelFileFormat(file);
          await uploadLocalModel(file, controller.signal);
          state.imported++;
        } catch (cause) {
          if (controller.signal.aborted) break;
          state.failed++;
          // Keep the DOM and error history bounded even for thousands of files.
          if (state.errors.length < 20)
            state.errors.push(`${state.current}: ${errorDetails(cause)}`);
        }
        state.complete++;
        state.doneBytes += file.size;
        publish();
      }
    } finally {
      state.cancelled = controller.signal.aborted;
      state.current = '';
      publish();
      cancel.current = null;
      if (alive.current) {
        setImporting(false);
        setRefresh((n) => n + 1);
      }
    }
  }
  return (
    <section className="grid min-w-0 gap-3" aria-label="Tones and IRs library">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          disabled={importing || !connected}
          onClick={() => setImportOpen(true)}
        >
          <UploadSimple aria-hidden="true" /> Import…
        </Button>
        <Button
          variant="outline"
          disabled={importing || !connected}
          ref={downloadButton}
          onClick={() => setDownloadOpen(true)}
        >
          <CloudArrowDown aria-hidden="true" /> Get from TONE3000
        </Button>
        <Button
          variant="ghost"
          disabled={!connected || importing}
          onClick={() => {
            setSaved('');
            setBuilding(true);
          }}
        >
          <Cube aria-hidden="true" /> Build a rig from captures
        </Button>
      </div>
      {progress && (
        <div
          className="grid gap-2 border-t border-border py-3"
          aria-label="Import progress"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status">
              {importing
                ? 'Importing'
                : progress.cancelled
                  ? 'Import cancelled'
                  : 'Import complete'}
              : {progress.complete} of {progress.total} files ·{' '}
              {progress.imported} stored · {progress.failed} failed
            </p>
            {importing && (
              <Button variant="ghost" onClick={() => cancel.current?.abort()}>
                Cancel import
              </Button>
            )}
          </div>
          <progress
            className="w-full"
            aria-label="Files processed"
            max={progress.total}
            value={progress.complete}
          />
          <Caption
            as="div"
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span className="min-w-0 break-words">
              {progress.current ||
                (progress.cancelled
                  ? 'Previously imported files are kept.'
                  : '')}
            </span>
            <span>
              {size(progress.doneBytes)} / {size(progress.bytes)}
            </span>
          </Caption>
          {progress.errors.length > 0 && (
            <details className="disclosure">
              <summary>
                Import failures
                {progress.failed > progress.errors.length ? ' (first 20)' : ''}
              </summary>
              <ul>
                {progress.errors.map((message, i) => (
                  <li key={i} className="text-sm break-words">
                    {message}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="m-0">
            {error}
          </p>
          <Button variant="outline" onClick={() => setRefresh((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}
      {files === null ? (
        !error && <StateNotice kind="loading" title="Reading your tones…" />
      ) : files.length === 0 ? (
        <Caption role="status">
          No captures or IRs yet. Import .nam and .wav files, or get tones from
          TONE3000.
        </Caption>
      ) : (
        <ModelBrowser
          models={files.map(deviceChoice)}
          only="mine"
          beside
          disabled={!connected}
          onTry={(choice) => setPreview(byId(choice.id))}
          folders={{
            list: folders,
            selected: folder,
            onSelect: setFolder,
            onCreate: (path) => void arrange({ kind: 'create', path }, path),
            onRename: (from, to) =>
              void arrange({ kind: 'rename', from, to }, to),
            onDelete: (path) =>
              void arrange(
                { kind: 'delete', path },
                path.includes('/')
                  ? path.slice(0, path.lastIndexOf('/'))
                  : null,
              ),
            onDeleteFiles: setEmptying,
          }}
          downloadHref={(choice) => modelDownload(choice.id)}
          onMove={(choice) => setMoving(byId(choice.id))}
          onDelete={(choice) => setDeleting(byId(choice.id))}
        />
      )}
      <MoveToFolderDialog
        open={moving !== null}
        count={1}
        noun="files"
        folders={folders}
        onClose={() => setMoving(null)}
        onMove={(path) => {
          if (moving) void arrange({ kind: 'move', ids: [moving.id], path });
          setMoving(null);
        }}
      />
      {emptying && (
        <DeleteFolderFiles
          path={emptying}
          onClose={() => setEmptying(null)}
          onDeleted={() => {
            setFolder(null);
            setRefresh((n) => n + 1);
          }}
        />
      )}
      {deleting && (
        <DeleteSoundDialog
          id={deleting.id}
          name={deleting.nam?.name || deleting.title}
          onCancel={() => setDeleting(null)}
          onDeleted={() => setRefresh((n) => n + 1)}
        />
      )}
      <input
        ref={filesInput}
        className="sr-only"
        tabIndex={-1}
        type="file"
        multiple
        accept=".nam,.wav"
        disabled={importing || !connected}
        aria-label="Add tone files"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = '';
          void add(files);
        }}
      />
      <input
        ref={(node) => {
          folderInput.current = node;
          node?.setAttribute('webkitdirectory', '');
        }}
        className="sr-only"
        tabIndex={-1}
        type="file"
        multiple
        disabled={importing || !connected}
        aria-label="Add a folder of tones"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = '';
          void add(files);
        }}
      />
      {saved && <p role="status">Saved {saved} in Mine.</p>}
      {building && (
        <CaptureRigBuilder
          onClose={() => setBuilding(false)}
          onSaved={(name) => {
            setSaved(name);
            setBuilding(false);
          }}
        />
      )}
      {importOpen && (
        <AdjustmentDialog
          title="Import captures and IRs"
          onCancel={() => setImportOpen(false)}
        >
          <div className="space-y-4">
            <p>
              .nam captures and .wav impulse responses · Up to 32 MB per file.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => filesInput.current?.click()}>
                <UploadSimple aria-hidden="true" /> Choose files
              </Button>
              <Button
                variant="outline"
                onClick={() => folderInput.current?.click()}
              >
                <FolderOpen aria-hidden="true" /> Choose folder
              </Button>
            </div>
            <Caption>
              Choose a folder to import a collection. You can cancel at any
              time; completed files stay in your library.
            </Caption>
          </div>
        </AdjustmentDialog>
      )}
      {preview && (
        <LibraryModelPreview
          key={preview.id}
          model={preview}
          onClose={() => setPreview(null)}
          onOpenRig={() => {
            setPreview(null);
            onOpenRig();
          }}
        />
      )}
      {downloadOpen && (
        <ModelPicker
          name="Tones and IRs"
          intent="download"
          returnFocus={() => downloadButton.current}
          initialFormat={format}
          onClose={() => setDownloadOpen(false)}
          onAudition={async () => {
            setRefresh((n) => n + 1);
          }}
        />
      )}
    </section>
  );
}
