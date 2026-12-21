// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  CaretDown,
  CaretRight,
  Folder,
  FolderOpen,
  FolderPlus,
  PencilSimple,
  Trash,
} from '@phosphor-icons/react';
import * as React from 'react';

import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '../components/ui/dialog';
import { FormField } from '../components/ui/form-layout';
import { Caption } from '../components/ui/text';
import { cn } from '../lib/cn';
import { folderLabel } from '../lib/folder-path';

/** One folder and how many files it holds directly. */
export type FolderCount = { path: string; files: number };

type Node = { path: string; name: string; depth: number; total: number };

/** Every folder and the folders above it, in order, with what each holds
 * including the folders inside it. */
function treeOf(folders: FolderCount[]): Node[] {
  const totals = new Map<string, number>();
  for (const { path, files } of folders) {
    const parts = path.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const at = parts.slice(0, i).join('/');
      totals.set(at, (totals.get(at) ?? 0) + files);
    }
  }
  return [...totals.keys()]
    .sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
    )
    .map((path) => {
      const parts = path.split('/');
      return {
        path,
        name: parts.at(-1)!,
        depth: parts.length - 1,
        total: totals.get(path) ?? 0,
      };
    });
}

/**
 * The folders a player keeps files in, as a tree with how many files each
 * holds. Each folder with folders inside opens and closes; New folder,
 * Rename and Delete sit at the top and act on the chosen folder. Folders
 * only arrange the list: moving a file never changes the file or the rigs
 * that use it.
 * @see docs/interface.md
 */
export function FolderTree({
  folders,
  total,
  selected,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  onDeleteFiles,
  noun = 'files',
  heading = true,
}: {
  folders: FolderCount[];
  /** Show its own "Folders" heading; off inside a sheet that has one. */
  heading?: boolean;
  /** Every file of this kind, in any folder. */
  total: number;
  /** The chosen folder; null shows every file. */
  selected: string | null;
  onSelect: (path: string | null) => void;
  onCreate: (path: string) => void;
  onRename: (from: string, to: string) => void;
  onDelete: (path: string) => void;
  /** Delete the folder and every file in it, after the device checks them. */
  onDeleteFiles?: (path: string) => void;
  noun?: string;
}) {
  const nodes = treeOf(folders);
  const parents = new Set(
    nodes.flatMap((n) =>
      n.path.includes('/') ? [n.path.slice(0, n.path.lastIndexOf('/'))] : [],
    ),
  );
  // The chosen folder and those on the way to it are open unless the player
  // closed them; every other folder is closed until opened.
  const [toggled, setToggled] = React.useState<Map<string, boolean>>(
    () => new Map(),
  );
  const isOpen = (path: string) =>
    toggled.get(path) ??
    (selected === path || (selected?.startsWith(`${path}/`) ?? false));
  const visible = nodes.filter((n) => {
    const parts = n.path.split('/');
    for (let i = 1; i < parts.length; i++)
      if (!isOpen(parts.slice(0, i).join('/'))) return false;
    return true;
  });
  const toggle = (path: string) =>
    setToggled((all) => new Map(all).set(path, !isOpen(path)));
  const [asking, setAsking] = React.useState<'create' | 'rename' | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const row = (
    path: string | null,
    name: string,
    count: number,
    depth: number,
  ) => {
    const current = selected === path;
    const folds = path !== null && parents.has(path);
    const expanded = path !== null && isOpen(path);
    const Icon = current || expanded ? FolderOpen : Folder;
    return (
      <li
        key={path ?? ''}
        className="flex min-w-0 items-center"
        style={{ paddingInlineStart: `${depth * 0.875}rem` }}
      >
        {folds ? (
          <button
            type="button"
            aria-label={`${expanded ? 'Close' : 'Open'} ${name}`}
            aria-expanded={expanded}
            onClick={() => toggle(path)}
            className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          >
            {expanded ? (
              <CaretDown aria-hidden="true" className="size-3.5" />
            ) : (
              <CaretRight aria-hidden="true" className="size-3.5" />
            )}
          </button>
        ) : (
          <span aria-hidden="true" className="size-8 shrink-0" />
        )}
        <button
          type="button"
          aria-current={current || undefined}
          title={path ? folderLabel(path) : undefined}
          onClick={() => onSelect(path)}
          className={cn(
            'flex min-h-touch min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm',
            'hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring',
            current && 'bg-accent font-medium',
          )}
        >
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
            {count}
          </span>
        </button>
      </li>
    );
  };
  return (
    <nav aria-label="Folders" className="grid min-w-0 content-start gap-1">
      <div className="flex items-center justify-between gap-1">
        {heading ? (
          <Caption
            as="span"
            className="text-xs font-medium tracking-wide uppercase"
          >
            Folders
          </Caption>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-0.5">
          <Button
            size="icon"
            variant="ghost"
            aria-label="New folder"
            title="New folder"
            onClick={() => setAsking('create')}
          >
            <FolderPlus aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Rename folder"
            title="Rename folder"
            disabled={selected === null}
            onClick={() => setAsking('rename')}
          >
            <PencilSimple aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Delete folder"
            title="Delete folder"
            disabled={selected === null}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash aria-hidden="true" />
          </Button>
        </div>
      </div>
      <ul className="m-0 grid min-w-0 list-none gap-0.5 p-0">
        {row(null, `All ${noun}`, total, 0)}
        {visible.map((n) => row(n.path, n.name, n.total, n.depth))}
      </ul>
      <FolderNameDialog
        open={asking !== null}
        title={asking === 'rename' ? 'Rename folder' : 'New folder'}
        description={
          asking === 'rename'
            ? 'Everything inside moves with it.'
            : selected
              ? `Inside ${folderLabel(selected)}. Use / to make a folder inside another.`
              : 'Use / to make a folder inside another.'
        }
        initial={asking === 'rename' && selected ? selected : ''}
        action={asking === 'rename' ? 'Rename' : 'Create'}
        onClose={() => setAsking(null)}
        onSubmit={(name) => {
          if (asking === 'rename' && selected) onRename(selected, name);
          else onCreate(selected ? `${selected}/${name}` : name);
          setAsking(null);
        }}
      />
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader
            title={`Delete ${selected ? folderLabel(selected) : 'folder'}?`}
          />
          <DialogBody>
            <Caption>
              Delete folder: the {noun} in it move up one level and no file is
              deleted.
              {onDeleteFiles &&
                ` Delete folder and ${noun}: they are deleted from this device, except any something still uses.`}
            </Caption>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            {onDeleteFiles && (
              <Button
                variant="destructive"
                onClick={() => {
                  if (selected) onDeleteFiles(selected);
                  setConfirmDelete(false);
                }}
              >
                Delete folder and {noun}…
              </Button>
            )}
            <Button
              onClick={() => {
                if (selected) onDelete(selected);
                setConfirmDelete(false);
              }}
            >
              Delete folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </nav>
  );
}

/** Asks for a folder name; `/` makes a folder inside another. */
export function FolderNameDialog(props: {
  open: boolean;
  title: string;
  description?: string;
  initial: string;
  action: string;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(next) => !next && props.onClose()}>
      {/* Mounted while open, so the name starts fresh each time. */}
      {props.open && <FolderNameForm {...props} />}
    </Dialog>
  );
}
function FolderNameForm({
  title,
  description,
  initial,
  action,
  onClose,
  onSubmit,
}: {
  title: string;
  description?: string;
  initial: string;
  action: string;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = React.useState(initial);
  const clean = name
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');
  const valid =
    !!clean && !clean.split('/').some((p) => p === '.' || p === '..');
  return (
    <DialogContent>
      <DialogHeader title={title} description={description} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) onSubmit(clean);
        }}
      >
        <DialogBody>
          <FormField>
            Folder name
            <input
              type="text"
              value={name}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!valid}>
            {action}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/** Moves the chosen files into a folder, or to the top level. */
export function MoveToFolderDialog(props: {
  open: boolean;
  /** How many files move. */
  count: number;
  folders: FolderCount[];
  noun?: string;
  onClose: () => void;
  onMove: (path: string) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(next) => !next && props.onClose()}>
      {/* Mounted while open, so no folder is chosen until the player picks. */}
      {props.open && <MoveToFolderForm {...props} />}
    </Dialog>
  );
}
function MoveToFolderForm({
  count,
  folders,
  noun = 'files',
  onClose,
  onMove,
}: {
  count: number;
  folders: FolderCount[];
  noun?: string;
  onClose: () => void;
  onMove: (path: string) => void;
}) {
  const nodes = treeOf(folders);
  const [choice, setChoice] = React.useState('');
  return (
    <DialogContent>
      <DialogHeader
        title={`Move ${count} ${count === 1 ? noun.replace(/s$/, '') : noun}`}
        description="Only where the library shows them changes; rigs that use them keep working."
      />
      <DialogBody>
        <ul
          aria-label="Folders"
          className="m-0 grid max-h-80 list-none gap-0.5 overflow-auto p-0"
        >
          {[{ path: '', name: 'Top level', depth: 0 }, ...nodes].map((n) => (
            <li key={n.path}>
              <button
                type="button"
                aria-pressed={choice === n.path}
                onClick={() => setChoice(n.path)}
                style={{ paddingInlineStart: `${0.5 + n.depth * 1}rem` }}
                className={cn(
                  'flex min-h-touch w-full items-center gap-2 rounded-md pr-2 text-left text-sm hover:bg-accent',
                  choice === n.path && 'bg-accent font-medium',
                )}
              >
                <Folder aria-hidden="true" className="size-4 shrink-0" />
                <span className="truncate">{n.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => onMove(choice)}>
          Move to {choice ? folderLabel(choice) : 'top level'}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
