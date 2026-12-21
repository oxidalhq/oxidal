// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import {
  completeCaptures,
  namedCaptures,
  presetArtwork,
  presetDetails,
} from './api';
import { PresetDetailsDialog } from './PresetDetails';
import { detailsMatch } from './presetMetadata';
vi.mock('./api', () => ({
  presetDetails: vi.fn(),
  // A TONE3000 file's pictures: none here, so the details keep their notes.
  presetArtwork: vi.fn(async () => []),
  artworkPath: () => '',
  saveArtwork: vi.fn(),
  namedCaptures: vi.fn(async () => ({ captures: [] })),
  completeCaptures: vi.fn(),
}));
HTMLDialogElement.prototype.showModal ??= function () {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function () {
  this.open = false;
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const entry = {
  kind: 'original' as const,
  id: 'a'.repeat(64),
  name: 'Warm amp',
};
const details = {
  description: 'Neck pickup\nLow gain',
  categories: ['Ambient'],
  copied_from: null,
};
const catalog = {
  revision: 'one',
  entries: [{ entry: { kind: entry.kind, id: entry.id }, details }],
};
it('reads details without a playback action and saves explicitly with its metadata revision', async () => {
  vi.mocked(presetDetails).mockResolvedValue(catalog);
  const changed = vi.fn();
  render(
    <PresetDetailsDialog
      entry={entry}
      editable
      onCancel={vi.fn()}
      onChanged={changed}
    />,
  );
  await screen.findByText(/Neck pickup/);
  expect(presetDetails).toHaveBeenCalledExactlyOnceWith();
  fireEvent.click(screen.getByRole('button', { name: 'Edit details' }));
  fireEvent.change(screen.getByLabelText('Description'), {
    target: { value: 'Warm lead' },
  });
  fireEvent.change(screen.getByLabelText('Categories'), {
    target: { value: ' Lead , Clean ' },
  });
  expect(presetDetails).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(presetDetails).toHaveBeenLastCalledWith({
    expected_revision: 'one',
    entry_kind: 'original',
    id: entry.id,
    description: 'Warm lead',
    categories: ['Lead', 'Clean'],
  });
});
it('retains draft text after an uncertain failure and requires reload before retry', async () => {
  vi.mocked(presetDetails)
    .mockResolvedValueOnce(catalog)
    .mockRejectedValueOnce(new Error('Details changed; refresh'));
  render(<PresetDetailsDialog entry={entry} editable onCancel={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
  fireEvent.change(screen.getByLabelText('Description'), {
    target: { value: 'Keep my draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Description')).toHaveValue('Keep my draft');
  expect(screen.getByRole('button', { name: 'Save details' })).toBeDisabled();
  expect(presetDetails).toHaveBeenCalledTimes(2);
});
it('matches descriptions and categories and preserves unknown metadata as an empty description', () => {
  expect(detailsMatch('Amp', details, 'neck')).toBe(true);
  expect(detailsMatch('Amp', details, 'ambient', 'ambient')).toBe(true);
  expect(detailsMatch('Amp', details, '', 'lead')).toBe(false);
  expect(detailsMatch('Amp', undefined, 'amp')).toBe(true);
  expect(detailsMatch('Amp', undefined, '', 'lead')).toBe(false);
});

it('offers to get the captures a TONE3000 preset only names, and saves a complete copy', async () => {
  vi.mocked(presetDetails).mockResolvedValue(catalog);
  vi.mocked(presetArtwork).mockResolvedValue([]);
  vi.mocked(namedCaptures).mockResolvedValue({
    captures: [
      { block_id: 'b1', tone_id: 69103, model_id: 555445, title: 'LA-2A' },
      { block_id: 'b2', tone_id: 69103, model_id: 555445, title: 'LA-2A' },
    ],
  });
  vi.mocked(completeCaptures).mockResolvedValue({
    owned_id: 'copy-1',
    downloaded: 1,
    reused: 0,
  });
  const changed = vi.fn();
  render(
    <PresetDetailsDialog
      entry={entry}
      editable
      onCancel={vi.fn()}
      onChanged={changed}
    />,
  );
  // Two blocks share one capture: it is counted once.
  expect(
    await screen.findByText(/1 capture is only named in this file/),
  ).toBeVisible();
  fireEvent.click(
    screen.getByRole('button', { name: 'Get captures from TONE3000' }),
  );
  await screen.findByText(/Saved a complete copy in Mine: Warm amp/);
  expect(completeCaptures).toHaveBeenCalledWith(
    entry.id,
    false,
    'Warm amp',
    expect.anything(),
  );
  expect(changed).toHaveBeenCalledOnce();
});

it('says which blocks were left out when TONE3000 no longer has their capture', async () => {
  vi.mocked(presetDetails).mockResolvedValue(catalog);
  vi.mocked(presetArtwork).mockResolvedValue([]);
  vi.mocked(namedCaptures).mockResolvedValue({
    captures: [
      { block_id: 'b1', tone_id: 69103, model_id: 555445, title: 'LA-2A' },
      { block_id: 'b2', tone_id: 72145, model_id: 597702, title: 'Marshall' },
    ],
  });
  vi.mocked(completeCaptures).mockResolvedValue({
    owned_id: 'copy-1',
    downloaded: 1,
    reused: 0,
    left_out: ['LA-2A'],
  });
  render(
    <PresetDetailsDialog
      entry={entry}
      editable
      onCancel={vi.fn()}
      onChanged={vi.fn()}
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Get captures from TONE3000' }),
  );
  expect(
    await screen.findByText(
      /plays offline without LA-2A, which TONE3000 no longer has/,
    ),
  ).toBeVisible();
});
