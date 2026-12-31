// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  editModelFolders,
  type LocalModel,
  localModels,
  modelFolders,
  publishCaptureRig,
  uploadLocalModel,
} from './api';
import { ModelLibrary } from './ModelLibrary';
vi.mock('./api', () => ({
  modelFolders: vi.fn().mockResolvedValue({ folders: [] }),
  editModelFolders: vi.fn().mockResolvedValue({ folders: [] }),
  localModels: vi.fn(),
  modelDownload: (id: string) => `/api/v1/models/local/${id}/download`,
  uploadLocalModel: vi.fn(),
  publishCaptureRig: vi.fn(),
}));
const model = (title: string, tone_id = 0): LocalModel => ({
  id: title,
  title,
  name: `${title}.wav`,
  format: 'ir',
  sha256: 'a'.repeat(64),
  tone_id,
  gear: '',
});
beforeEach(() => {
  vi.mocked(modelFolders).mockResolvedValue({ folders: [] });
  vi.mocked(localModels).mockResolvedValue({ data: [], next: null });
  vi.mocked(uploadLocalModel).mockImplementation(async (file) =>
    model(file.name),
  );
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it('reads every page of captures and IRs and searches them together', async () => {
  vi.mocked(localModels).mockImplementation(
    async (after, _signal, _all, filter) =>
      filter?.format === 'nam'
        ? {
            data: [{ ...model('Clean amp'), format: 'nam', gear: 'amp' }],
            next: null,
          }
        : after
          ? { data: [model('Later cab')], next: null }
          : { data: [model('First cab', 42)], next: 'next-cursor' },
  );
  render(<ModelLibrary connected onOpenRig={() => {}} />);
  expect(await screen.findByText('Later cab')).toBeVisible();
  expect(screen.getByText('First cab')).toBeVisible();
  expect(screen.getByText('Clean amp')).toBeVisible();
  expect(localModels).toHaveBeenCalledWith(
    'next-cursor',
    expect.any(AbortSignal),
    true,
    { format: 'ir', query: '' },
  );
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'clean' },
  });
  await waitFor(() => expect(screen.queryByText('First cab')).toBeNull());
  expect(screen.getByText('Clean amp')).toBeVisible();
});
it('imports a collection over one GB sequentially without the picker collection-size cap', async () => {
  let concurrent = 0;
  let maximum = 0;
  vi.mocked(uploadLocalModel).mockImplementation(async (file) => {
    concurrent++;
    maximum = Math.max(maximum, concurrent);
    await Promise.resolve();
    concurrent--;
    return model(file.name);
  });
  render(<ModelLibrary connected onOpenRig={() => {}} />);
  const files = Array.from({ length: 40 }, (_, i) => {
    const file = new File(['fixture'], `Cab ${i}.wav`);
    Object.defineProperty(file, 'size', { value: 31 * 1024 ** 2 });
    return file;
  });
  fireEvent.change(screen.getByLabelText('Add tone files'), {
    target: { files },
  });
  await screen.findByText(/Import complete: 40 of 40 files/);
  expect(uploadLocalModel).toHaveBeenCalledTimes(40);
  expect(maximum).toBe(1);
  expect(screen.getByRole('progressbar')).toHaveValue(40);
});
it('reports individual failures and keeps successfully imported files', async () => {
  render(<ModelLibrary connected onOpenRig={() => {}} />);
  const tooBig = new File(['fixture'], 'Huge.nam');
  Object.defineProperty(tooBig, 'size', { value: 33 * 1024 ** 2 });
  fireEvent.change(screen.getByLabelText('Add tone files'), {
    target: {
      files: [
        new File(['{}'], 'Good.nam'),
        tooBig,
        new File(['text'], 'Notes.txt'),
      ],
    },
  });
  await screen.findByText(
    /Import complete: 3 of 3 files · 1 stored · 2 failed/,
  );
  expect(uploadLocalModel).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Import failures'));
  expect(screen.getByText(/Huge.nam: Each file/)).toBeVisible();
});
it('cancels the in-flight upload and does not start remaining files', async () => {
  vi.mocked(uploadLocalModel).mockImplementation(
    (_file, signal) =>
      new Promise((_resolve, reject) =>
        signal!.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        ),
      ),
  );
  render(<ModelLibrary connected onOpenRig={() => {}} />);
  fireEvent.change(screen.getByLabelText('Add tone files'), {
    target: {
      files: [new File(['wav'], 'First.wav'), new File(['wav'], 'Second.wav')],
    },
  });
  await screen.findByRole('button', { name: 'Cancel import' });
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Cancel import' })),
  );
  await screen.findByText(/Import cancelled: 0 of 2 files/);
  expect(uploadLocalModel).toHaveBeenCalledTimes(1);
});

it('builds four ordered scenes from Library, confirms unknown roles and retries the same request', async () => {
  const names = ['Combo', 'Head', 'Stack', 'Mystery'];
  const roles = ['amp-cab', 'amp', 'full-rig', ''];
  vi.mocked(localModels).mockImplementation(
    async (_after, _signal, _all, filter) => ({
      data:
        filter?.format === 'ir'
          ? [model('Cabinet')]
          : names.map((name, i) => ({
              ...model(name),
              gear: roles[i],
              format: 'nam',
            })),
      next: null,
    }),
  );
  vi.mocked(publishCaptureRig)
    .mockRejectedValueOnce(new Error('Temporary failure'))
    .mockResolvedValueOnce({ manifest: { name: 'Four sounds' } } as Awaited<
      ReturnType<typeof publishCaptureRig>
    >);
  render(<ModelLibrary connected onOpenRig={() => {}} />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Build a rig from captures' }),
  );
  const dialog = within(
    await screen.findByRole('dialog', { name: 'Build a rig from captures' }),
  );
  fireEvent.change(dialog.getByLabelText('Rig name'), {
    target: { value: 'Four sounds' },
  });
  for (const [i, scene] of ['Clean', 'Crunch', 'Lead', 'Dirt'].entries()) {
    fireEvent.click(
      dialog.getByRole('button', { name: scene + ' · Choose capture' }),
    );
    fireEvent.click(await dialog.findByRole('button', { name: names[i] }));
  }
  const save = dialog.getByRole('button', { name: 'Save rig' });
  expect(save).toBeDisabled();
  fireEvent.change(dialog.getByLabelText('Dirt capture type'), {
    target: { value: 'amp' },
  });
  fireEvent.change(
    dialog.getByLabelText('Shared cabinet for amp-only scenes'),
    { target: { value: 'Cabinet' } },
  );
  fireEvent.click(save);
  await dialog.findByRole('alert');
  fireEvent.click(save);
  await screen.findByText('Saved Four sounds in Mine.');
  const requests = vi
    .mocked(publishCaptureRig)
    .mock.calls.map(([body]) => body);
  expect(requests[0]).toEqual({
    request_id: expect.any(String),
    name: 'Four sounds',
    cabinet: 'Cabinet',
    captures: names.map((asset, i) => ({
      asset,
      role: i % 2 ? 'amp' : 'full_rig',
    })),
  });
  expect(requests[1]).toEqual(requests[0]);
});

it('filters captures and IRs by gear', async () => {
  vi.mocked(localModels).mockImplementation(
    async (_after, _signal, _all, filter) => ({
      data:
        filter?.format === 'nam'
          ? [{ ...model('Plexi head'), format: 'nam', gear: 'amp' }]
          : [model('Room verb'), { ...model('Small hall'), gear: 'ir' }],
      next: null,
    }),
  );
  const user = userEvent.setup();
  render(<ModelLibrary connected onOpenRig={() => {}} />);
  await screen.findByText('Plexi head');
  await user.click(screen.getByRole('combobox', { name: 'Gear' }));
  await user.click(screen.getByRole('option', { name: 'Amp head' }));
  expect(screen.getByText('Plexi head')).toBeVisible();
  expect(screen.queryByText('Room verb')).toBeNull();
});

it('moves a file to another folder without changing it', async () => {
  vi.mocked(modelFolders).mockResolvedValue({
    folders: [{ path: 'Pack/57', files: 1 }],
  });
  vi.mocked(editModelFolders).mockResolvedValue({
    folders: [{ path: 'Pack/57', files: 0 }],
  });
  vi.mocked(localModels).mockImplementation(
    async (_after, _signal, _all, filter) => ({
      data:
        filter?.format === 'ir'
          ? [{ ...model('Close mic'), folder: 'Pack/57' }]
          : [],
      next: null,
    }),
  );
  render(<ModelLibrary connected onOpenRig={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Close mic/ }));
  expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute(
    'href',
    '/api/v1/models/local/Close mic/download',
  );
  fireEvent.click(screen.getByRole('button', { name: /Move to folder/ }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Top level' }));
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Move to top level' }),
  );
  await waitFor(() =>
    expect(editModelFolders).toHaveBeenCalledWith({
      kind: 'move',
      ids: ['Close mic'],
      path: '',
    }),
  );
});
