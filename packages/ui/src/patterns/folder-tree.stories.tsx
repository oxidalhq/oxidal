// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import { Caption } from '../components/ui/text';
import { folderLabel } from '../lib/folder-path';
import {
  type FolderCount,
  FolderTree,
  MoveToFolderDialog,
} from './folder-tree';

const meta: Meta = {
  id: 'patterns-folder-tree',
  title: 'Classic/Tones/Folder tree',
  parameters: { layout: 'padded' },
};
export default meta;

/** One cabinet IR pack as it arrives: one folder per microphone. */
const PACK = 'Studio 4x12';
const START: FolderCount[] = [
  ...['57', '121', '160', '421', '441', '545'].map((mic) => ({
    path: `${PACK}/${mic}`,
    files: 189,
  })),
  { path: `${PACK}/Mix ready`, files: 15 },
];

function rename(folders: FolderCount[], from: string, to: string) {
  return folders.map((f) =>
    f.path === from || f.path.startsWith(`${from}/`)
      ? { ...f, path: to + f.path.slice(from.length) }
      : f,
  );
}

function Demo() {
  const [folders, setFolders] = useState(START);
  const [selected, setSelected] = useState<string | null>(`${PACK}/57`);
  const [moving, setMoving] = useState(false);
  const total = folders.reduce((sum, f) => sum + f.files, 0);
  return (
    <div className="grid max-w-3xl gap-6 sm:grid-cols-[16rem_minmax(0,1fr)]">
      <FolderTree
        noun="IRs"
        folders={folders}
        total={total}
        selected={selected}
        onSelect={setSelected}
        onCreate={(path) => {
          setFolders((all) => [...all, { path, files: 0 }]);
          setSelected(path);
        }}
        onRename={(from, to) => {
          setFolders((all) => rename(all, from, to));
          setSelected(to);
        }}
        onDelete={(path) => {
          setFolders((all) => all.filter((f) => f.path !== path));
          setSelected(null);
        }}
      />
      <div className="grid content-start gap-2">
        <Caption>
          Showing {selected ? folderLabel(selected) : 'every IR'}.
        </Caption>
        <Button
          variant="outline"
          className="justify-self-start"
          onClick={() => setMoving(true)}
        >
          Move 3 IRs to a folder…
        </Button>
      </div>
      <MoveToFolderDialog
        open={moving}
        count={3}
        noun="IRs"
        folders={folders}
        onClose={() => setMoving(false)}
        onMove={() => setMoving(false)}
      />
    </div>
  );
}

/**
 * Cabinet IRs arranged in folders: a pack arrives with one folder per
 * microphone; the player renames it, makes a Favourites folder and moves
 * IRs there. Files keep their identity, so rigs keep working.
 */
export const CabinetFolders: StoryObj = {
  name: 'Cabinet IR folders',
  render: () => <Demo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const tree = canvas.getByRole('navigation', { name: 'Folders' });
    await expect(
      within(tree).getByRole('button', { name: /All IRs\s*1149/ }),
    ).toBeVisible();
    await userEvent.click(
      within(tree).getByRole('button', { name: /New folder/ }),
    );
    await userEvent.type(
      page.getByRole('textbox', { name: 'Folder name' }),
      'Favourites',
    );
    await userEvent.click(page.getByRole('button', { name: 'Create' }));
    await expect(
      canvas.getByText(`Showing ${PACK} › 57 › Favourites.`),
    ).toBeVisible();
    await userEvent.click(
      within(tree).getByRole('button', { name: new RegExp(`^${PACK}`) }),
    );
    await userEvent.click(within(tree).getByRole('button', { name: /Rename/ }));
    const field = page.getByRole('textbox', { name: 'Folder name' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Live 4x12');
    await userEvent.click(page.getByRole('button', { name: 'Rename' }));
    await expect(
      within(tree).getByRole('button', { name: /^57\s*189/ }),
    ).toBeVisible();
    await expect(canvas.getByText('Showing Live 4x12.')).toBeVisible();
  },
};
