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
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import {
  importPreset,
  presetArtwork,
  presetDetails,
  presetLibrary,
  publishRig,
  rigNativeSources,
  saveArtwork,
  setKeepReady,
} from './api';
import { Library } from './Library';

vi.mock('./api', () => ({
  // The TONE3000 browser above the imported files.
  localModels: vi.fn(async () => ({ data: [] })),
  tone3000Profile: vi.fn(async () => 'sample-player'),
  tone3000Tones: vi.fn(async () => ({ data: [], page: 1, total_pages: 1 })),
  tone3000Models: vi.fn(async () => ({ data: [] })),
  stageTone3000: vi.fn(),
  tone3000Account: vi.fn(async () => ({ client_id: null })),
  tone3000Tone: vi.fn(),
  toneImage: (id: number) => `/api/v1/tone3000/tones/${id}/image`,
  importPreset: vi.fn(),
  publishRig: vi.fn(),
  rigNativeSources: vi.fn(),
  rigLibrary: vi.fn(async () => ({ native_profile: 'native', presets: [] })),
  keepReady: vi.fn(async () => ({ revisions: [] })),
  setKeepReady: vi.fn(async (revisions: string[]) => ({ revisions })),
  presetLibrary: vi.fn(async () => []),
  presetArtwork: vi.fn(async () => []),
  saveArtwork: vi.fn(async () => {}),
  artworkPath: (id: string, _owned: boolean, key: string) =>
    `/api/v1/presets/${id}/artwork/${key}`,
  playbackState: vi.fn(() => new Promise(() => {})),
  presetDetails: vi.fn(async () => ({ revision: 'r', entries: [] })),
  libraryCatalog: vi.fn(async () => ({
    revision: 'c',
    items: [],
    starter_offered: true,
  })),
}));
// Library sections have their own tests; this one covers the import form.
vi.mock('./features/library/oxidal', () => ({ OxidalSounds: () => null }));
vi.mock('./ModelLibrary', () => ({ ModelLibrary: () => null }));
vi.mock('./SavedRigs', () => ({ SavedRigs: () => null }));
vi.mock('./components/media/BackingTracks', () => ({
  BackingTracks: () => null,
}));
vi.mock('./LibraryManagement', () => ({ LibraryManagement: () => null }));
vi.mock('./components/media/StemSongs', () => ({ StemSongs: () => null }));
afterEach(() => {
  cleanup();
  window.location.hash = '';
  sessionStorage.removeItem('oxidal-page:library-preset-category');
  sessionStorage.removeItem('oxidal-page:library-tone3000-gear');
});

it('finds imported presets by capture gear and keeps available pictures', async () => {
  window.location.hash = '#library/tone3000';
  vi.mocked(presetLibrary).mockResolvedValueOnce([
    { sha256: 'a', name: 'First', blocks: 1 },
    { sha256: 'b', name: 'Second', blocks: 1 },
  ] as never);
  const cached = new Set<string>();
  vi.mocked(saveArtwork).mockImplementation(async (_id, _owned, key) => {
    cached.add(key);
  });
  vi.mocked(presetArtwork).mockImplementation(
    async (id) =>
      [
        {
          block_id: id,
          title: id === 'a' ? 'Bright amp' : 'Delay',
          gear: id === 'a' ? 'amp' : 'pedal',
          key: id,
          cached: cached.has(id),
          creator: id === 'a' ? 'Maker' : null,
        },
      ] as never,
  );
  const user = userEvent.setup();
  const { container } = render(<Library connected onOpenRig={() => {}} />);
  fireEvent.click(
    await screen.findByRole('radio', { name: /^Imported presets/ }),
  );
  const gear = await screen.findByRole('combobox', { name: 'Gear' });
  await user.click(gear);
  await user.click(screen.getByRole('option', { name: 'Amp head' }));
  expect(screen.getByText('First')).toBeVisible();
  expect(screen.queryByText('Second')).toBeNull();
  await waitFor(() =>
    expect(saveArtwork).toHaveBeenCalledWith(
      'a',
      false,
      'a',
      expect.any(AbortSignal),
    ),
  );
  await waitFor(() =>
    expect(
      container.querySelector('img[src="/api/v1/presets/a/artwork/a"]'),
    ).toBeInTheDocument(),
  );
});

it('shows TONE3000 factory presets apart from the ones the player imported', async () => {
  window.location.hash = '#library/tone3000';
  vi.mocked(presetLibrary).mockResolvedValueOnce([
    { sha256: 'a', name: 'Bogner Fullstack', blocks: 1, factory: true },
    { sha256: 'b', name: 'My Import', blocks: 1, factory: false },
  ] as never);
  vi.mocked(presetArtwork).mockResolvedValue([] as never);
  render(<Library connected onOpenRig={() => {}} />);
  fireEvent.click(
    await screen.findByRole('radio', { name: /^Imported presets/ }),
  );
  fireEvent.click(
    await screen.findByRole('radio', { name: 'TONE3000 factory (1)' }),
  );
  expect(await screen.findByText('Bogner Fullstack')).toBeVisible();
  expect(screen.queryByText('My Import')).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Imported (1)' }));
  expect(await screen.findByText('My Import')).toBeVisible();
  expect(screen.queryByText('Bogner Fullstack')).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'All (2)' }));
});

it('stops a preset import in flight and says what may still happen', async () => {
  window.location.hash = '#library/tone3000';
  let signal: AbortSignal | undefined;
  vi.mocked(importPreset).mockImplementation(
    (_file, abort) =>
      new Promise((_, reject) => {
        signal = abort;
        abort?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
      }),
  );
  render(<Library connected onOpenRig={() => {}} />);
  // Imported preset files have their own tab under TONE3000.
  fireEvent.click(
    await screen.findByRole('radio', { name: /^Imported presets/ }),
  );
  const input = await screen.findByLabelText('TONE3000 preset file');
  fireEvent.change(input, {
    target: { files: [new File(['x'], 'a.t3kpreset')] },
  });
  // Choosing the file imports it: there is no second Import step.
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel import' }));
  expect(signal?.aborted).toBe(true);
  expect(await screen.findByText(/Import stopped/)).toBeVisible();
  await waitFor(() => expect(presetLibrary).toHaveBeenCalledTimes(2));
});

it.each([
  ['presets', 'Mine', 'mine'],
  ['sounds', 'Tones and IRs', 'tones'],
  ['discover', 'Oxidal sounds', 'oxidal'],
])('old link #library/%s lands on %s', async (old, tab, id) => {
  window.location.hash = `#library/${old}`;
  render(<Library connected onOpenRig={() => {}} />);
  expect(await screen.findByRole('button', { name: tab })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(window.location.hash).toBe(`#library/${id}`);
});

it('switches between sounds and media from the same directory', async () => {
  window.location.hash = '#library/setlist';
  render(<Library connected onOpenRig={() => {}} />);
  const backing = await screen.findByRole('button', {
    name: 'Backing tracks',
  });
  fireEvent.click(backing);
  expect(backing).toHaveAttribute('aria-current', 'page');
  expect(window.location.hash).toBe('#library/backing');
  const mine = screen.getByRole('button', { name: 'Mine' });
  fireEvent.click(mine);
  expect(mine).toHaveAttribute('aria-current', 'page');
  expect(backing).not.toHaveAttribute('aria-current');
});

it('keeps the selected category on return and explains a filtered TONE3000 result', async () => {
  window.location.hash = '#library/tone3000';
  const available = {
    revision: 'details',
    entries: [
      {
        entry: { kind: 'rig' as const, id: 'a'.repeat(64) },
        details: { categories: ['Clean'], description: '' },
      },
    ],
  };
  vi.mocked(presetDetails)
    .mockResolvedValueOnce(available)
    .mockResolvedValueOnce(available);
  const user = userEvent.setup();
  const first = render(<Library connected onOpenRig={() => {}} />);
  fireEvent.click(
    await screen.findByRole('radio', { name: /^Imported presets/ }),
  );
  const category = await screen.findByRole('combobox', { name: 'Category' });
  await user.click(category);
  await user.click(screen.getByRole('option', { name: 'Clean' }));
  expect(
    screen.getByText('No TONE3000 presets match these filters.'),
  ).toBeVisible();
  first.unmount();
  render(<Library connected onOpenRig={() => {}} />);
  expect(
    await screen.findByRole('combobox', { name: 'Category' }),
  ).toHaveTextContent('Clean');
  const field = screen.getByRole('searchbox', { name: 'Search presets' });
  fireEvent.change(field, { target: { value: 'test' } });
  const clear = screen.getByRole('button', { name: 'Clear preset search' });
  clear.focus();
  fireEvent.click(clear);
  expect(field).toHaveFocus();
  expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent(
    'Clean',
  );
});

it('asks before saving a compatible imported chain as a bank rig', async () => {
  window.location.hash = '#library/tone3000';
  const id = 'a'.repeat(64);
  const revision = 'b'.repeat(64);
  const preset = {
    name: 'Raw blues',
    sha256: id,
    size_bytes: 100,
    block_count: 1,
    embedded_bytes: 60,
    playback_available: true,
  };
  vi.mocked(presetLibrary).mockResolvedValueOnce([preset] as never);
  vi.mocked(rigNativeSources).mockResolvedValueOnce([
    { source: { kind: 'original', preset: id }, preset },
  ] as never);
  vi.mocked(publishRig).mockResolvedValueOnce({
    revision,
    manifest: { name: preset.name },
  } as never);
  const user = userEvent.setup();
  const open = vi.fn();
  render(<Library connected onOpenRig={open} />);
  await user.click(
    await screen.findByRole('radio', { name: /^Imported presets/ }),
  );
  await user.click(
    await screen.findByRole('button', { name: 'More for Raw blues' }),
  );
  await user.click(
    screen.getByRole('menuitem', { name: 'Add to Gapless Bank…' }),
  );
  expect(publishRig).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Create and add' }));
  await waitFor(() => expect(setKeepReady).toHaveBeenCalledWith([revision]));
  expect(publishRig).toHaveBeenCalledWith(
    expect.objectContaining({
      resources: { 'preset-0': { kind: 'original', preset: id } },
    }),
  );
  expect(open).not.toHaveBeenCalled();
});
