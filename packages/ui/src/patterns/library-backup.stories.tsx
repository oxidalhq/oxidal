// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';

import {
  type BackupSize,
  LibraryBackup,
  type LibraryLoad,
  type LoadReview,
} from './library-backup';

const meta: Meta = {
  id: 'patterns-library-backup',
  title: 'Classic/Device/Library backup',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

const FILE = 'oxidal-backup-2026-12-30.tar';
const SIZE: BackupSize = {
  library: '880 MB',
  recordings: { count: 14, size: '1.9 GB' },
};
const REVIEW: LoadReview = {
  made: 'Saved 30 December 2026 by Oxidal 1.0.0',
  counts: [
    { label: 'Presets', add: 42, here: 6 },
    { label: 'NAM captures and IRs', add: 118, here: 0 },
    { label: 'Recordings', add: 14, here: 0 },
    { label: 'Stems', add: 5, here: 0 },
  ],
  settings: [
    { label: 'Set list and preset names', add: 24, kept: 0 },
    { label: 'Chord sheets', add: 5, kept: 0 },
    { label: 'MIDI map', add: 3, kept: 1 },
  ],
  wholeSetList: false,
  problems: [],
  problemCount: 0,
  size: '2.8 GB',
  changes: true,
};

const addClicked = fn();
const cancelClicked = fn();

function Sample({
  load = null,
  size = SIZE,
  ...rest
}: {
  load?: LibraryLoad | null;
  size?: BackupSize | null;
  notice?: { tone: 'info' | 'error'; text: string };
  loadDisabled?: boolean;
}) {
  const [recordings, setRecordings] = useState(true);
  const [current, setCurrent] = useState(load);
  return (
    <div className="mx-auto max-w-3xl">
      <LibraryBackup
        size={size}
        recordings={recordings}
        onRecordings={setRecordings}
        href={`#download-${recordings ? 'all' : 'library'}`}
        load={current}
        onFile={(file) =>
          setCurrent({ phase: 'sending', name: file.name, percent: 0 })
        }
        onAdd={addClicked}
        onCancel={cancelClicked}
        onClose={() => setCurrent(null)}
        {...rest}
      />
    </div>
  );
}

export const SaveChoice: Story = {
  name: 'Choose whether recordings are saved',
  render: () => <Sample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const link = () => canvas.getByRole('link', { name: 'Download backup' });
    await expect(link()).toHaveAttribute('href', '#download-all');
    await userEvent.click(
      canvas.getByRole('switch', { name: 'Save recordings and stems too' }),
    );
    await expect(link()).toHaveAttribute('href', '#download-library');
  },
};
export const NoRecordings: Story = {
  name: 'Nothing recorded yet',
  render: () => <Sample size={{ library: '12.4 MB' }} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('switch')).toBeDisabled();
  },
};
export const Sending: Story = {
  name: 'The file is on its way',
  render: () => <Sample load={{ phase: 'sending', name: FILE, percent: 37 }} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }));
    await expect(cancelClicked).toHaveBeenCalled();
  },
};
export const Paused: Story = {
  name: 'The connection was lost',
  render: () => <Sample load={{ phase: 'paused', name: FILE, percent: 37 }} />,
};
export const Elsewhere: Story = {
  name: 'Another screen sends the file',
  render: () => (
    <Sample load={{ phase: 'elsewhere', name: FILE, percent: 37 }} />
  ),
};
export const Checking: Story = {
  name: 'The file is being checked',
  render: () => (
    <Sample load={{ phase: 'checking', name: FILE, percent: 64 }} />
  ),
};
export const Ready: Story = {
  name: 'Review before anything changes',
  render: () => (
    <Sample load={{ phase: 'ready', name: FILE, review: REVIEW }} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/Different here, so yours stays: MIDI map/),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add 2.8 GB to this Oxidal' }),
    );
    await expect(addClicked).toHaveBeenCalled();
  },
};
export const ReadyWithProblems: Story = {
  name: 'Some files cannot be used',
  render: () => (
    <Sample
      load={{
        phase: 'ready',
        name: FILE,
        review: {
          ...REVIEW,
          wholeSetList: true,
          problems: [
            {
              name: `presets/${'4f'.repeat(32)}.t3kpreset`,
              reason: 'Its content does not match its name',
            },
          ],
          problemCount: 3,
        },
      }}
    />
  ),
};
export const NothingNew: Story = {
  name: 'Everything is already here',
  render: () => (
    <Sample
      load={{
        phase: 'ready',
        name: FILE,
        review: {
          ...REVIEW,
          counts: REVIEW.counts.map((line) => ({
            ...line,
            add: 0,
            here: line.add + line.here,
          })),
          settings: [],
          changes: false,
        },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: /^Add/ })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Close' }));
    await expect(
      canvas.getByRole('button', { name: 'Choose a backup…' }),
    ).toBeVisible();
  },
};
export const Adding: Story = {
  name: 'The library is being added to',
  render: () => <Sample load={{ phase: 'adding', name: FILE }} />,
};
export const Done: Story = {
  name: 'The backup is loaded',
  render: () => <Sample load={{ phase: 'done', name: FILE }} />,
};
export const Refused: Story = {
  name: 'The file cannot be used',
  render: () => (
    <Sample
      load={{
        phase: 'refused',
        name: FILE,
        reason:
          'This backup was made by a newer Oxidal. Update this Oxidal, then try again.',
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible();
  },
};
export const Protected: Story = {
  name: 'Protect is on',
  render: () => (
    <Sample
      loadDisabled
      notice={{
        tone: 'info',
        text: 'Protect is on. You can save a backup, but not load one.',
      }}
    />
  ),
};
export const Unfinished: Story = {
  name: 'An earlier load did not finish',
  render: () => (
    <Sample
      loadDisabled
      notice={{
        tone: 'error',
        text: 'An earlier backup did not finish loading. Restart Oxidal to finish it.',
      }}
    />
  ),
};
