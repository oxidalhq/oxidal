// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { RestoreState, RestoreStatus } from './api';
import { dataSize } from './lib/dataSize';
import { LibraryLoader, type LoadTransport } from './lib/libraryLoad';
import { LibraryBackup } from './LibraryBackup';

const mocks = vi.hoisted(() => ({ protect: false }));
vi.mock('./components/media/sessionMedia', () => ({
  useProtect: () => mocks.protect,
}));
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  backupSizes: async () => ({
    library_bytes: 880_000_000,
    recordings_bytes: 1_900_000_000,
    recordings: 14,
    media: true,
  }),
}));

const ready: RestoreState = {
  id: 'r1',
  name: 'backup.tar',
  bytes: 10,
  received: 10,
  phase: 'ready',
  checked: 10,
  check_bytes: 10,
  reason: null,
  review: {
    created_at: '2026-12-30T10:00:00Z',
    version: '1.0.0',
    recordings: true,
    items: [{ item: 'presets', add: 42, here: 6 }],
    settings: [{ settings: 'midi_map', add: 0, kept: 2 }],
    whole_set_list: false,
    problems: [],
    problem_count: 0,
    add_bytes: 2_800_000_000,
  },
};

function show(status: RestoreStatus) {
  const api = {
    restoreStatus: vi.fn<LoadTransport['restoreStatus']>(async () => status),
    startRestore: vi.fn<LoadTransport['startRestore']>(),
    sendRestorePiece: vi.fn<LoadTransport['sendRestorePiece']>(),
    applyRestore: vi.fn<LoadTransport['applyRestore']>(async () => ready),
    closeRestore: vi.fn<LoadTransport['closeRestore']>(async () => {}),
  };
  const loader = new LibraryLoader(api, { retry: 5, poll: 1 });
  render(<LibraryBackup connected loader={loader} />);
  return api;
}

afterEach(cleanup);
beforeEach(() => {
  mocks.protect = false;
  localStorage.clear();
});

it('downloads recordings unless they are switched off', async () => {
  show({ restore: null, unfinished: false });
  await screen.findByText(/14 recordings, 1\.9 GB/);
  const link = () => screen.getByRole('link', { name: 'Download backup' });
  expect(link()).toHaveAttribute(
    'href',
    '/api/v1/backup/library?recordings=true',
  );
  await userEvent.click(screen.getByRole('switch'));
  expect(link()).toHaveAttribute(
    'href',
    '/api/v1/backup/library?recordings=false',
  );
});

it('shows what is new and adds it only when asked', async () => {
  const api = show({ restore: ready, unfinished: false });
  expect(
    await screen.findByRole('row', { name: 'Presets 42 6' }),
  ).toBeVisible();
  expect(screen.getByText(/yours stays: MIDI map \(2\)/)).toBeVisible();
  expect(api.applyRestore).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole('button', { name: 'Add 2.8 GB to this Oxidal' }),
  );
  expect(api.applyRestore).toHaveBeenCalledWith('r1');
});

it('says when another screen is sending the file', async () => {
  show({
    restore: { ...ready, phase: 'receiving', received: 5, review: null },
    unfinished: false,
  });
  expect(
    await screen.findByText('Another screen is sending a backup'),
  ).toBeVisible();
  expect(screen.getByText('50%')).toBeVisible();
});

it('allows saving but not loading while Protect is on', async () => {
  mocks.protect = true;
  show({ restore: null, unfinished: false });
  expect(await screen.findByText(/Protect is on/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Download backup' })).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Choose a backup…' }),
  ).toBeDisabled();
});

it('offers to remove a load that could not finish', async () => {
  const api = show({ restore: null, unfinished: true });
  await userEvent.click(
    await screen.findByRole('button', { name: 'Remove it' }),
  );
  expect(api.closeRestore).toHaveBeenCalledOnce();
});

it('writes sizes the way a file browser does', () => {
  expect([500, 12_400_000, 1_900_000_000].map(dataSize)).toEqual([
    '1 kB',
    '12 MB',
    '1.9 GB',
  ]);
});
