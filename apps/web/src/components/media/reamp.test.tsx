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

import type { MediaAsset } from '../../api';
import { ReampDialog } from './DiReamps';

afterEach(cleanup);

const di = (channels: number): MediaAsset => ({
  id: '01JD2W8T3N8M4K6V0P7Q9R1S2T',
  title: 'DI take 3',
  kind: 'di',
  schema: 1,
  created_at: '2026-11-11T10:00:00.000Z',
  playback: { trim_db: 0 },
  source: null,
  provenance: { kind: 'record_di' },
  renders: [
    {
      channels,
      file: 'play-48000.f32',
      frames: 48000 * 134,
      rate: 48000,
      sha256: 'y',
    },
  ],
});

const rig = (error: string | null = null) => ({
  configured: { revision: 'now' },
  control: {
    prepared: [
      { revision: 'now', name: 'Glass Clean', error: null },
      { revision: 'next', name: 'Dirt', error },
    ],
  },
});
const api = vi.hoisted(() => ({
  rigAudioState: vi.fn(),
  rigDocument: vi.fn(),
  playThrough: vi.fn(),
}));
vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  ...api,
}));

it('names a playing preset that is not one of the loaded ones', async () => {
  const state = rig();
  state.control!.prepared = [];
  api.rigAudioState.mockResolvedValue(state);
  api.rigDocument.mockResolvedValue({ manifest: { name: 'Night Drive' } });
  render(<ReampDialog asset={di(1)} onClose={vi.fn()} onStart={vi.fn()} />);
  await screen.findByText(/saved as “Night Drive”/);
});

it('starts at once with the preset playing now', async () => {
  api.rigAudioState.mockResolvedValue(rig());
  const onStart = vi.fn(async () => {});
  const onClose = vi.fn();
  render(<ReampDialog asset={di(1)} onClose={onClose} onStart={onStart} />);
  await screen.findByText(/saved as “Glass Clean”/);
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onStart).toHaveBeenCalledWith({
    source: '01JD2W8T3N8M4K6V0P7Q9R1S2T',
    channel: 0,
    processing: 'current',
    tailSeconds: 2,
    monitoring: true,
    title: 'Glass Clean',
  });
});

it('keeps the fine choices under More options', async () => {
  api.rigAudioState.mockResolvedValue(rig());
  const onStart = vi.fn(async () => {});
  render(<ReampDialog asset={di(2)} onClose={() => {}} onStart={onStart} />);
  await screen.findByText(/saved as “Glass Clean”/);
  expect(screen.queryByRole('radio', { name: 'Right' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'More options' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Right' }));
  fireEvent.click(screen.getByRole('radio', { name: 'As recorded' }));
  fireEvent.click(screen.getByRole('radio', { name: '5 s' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Hear it now' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  await waitFor(() =>
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 1,
        processing: 'none',
        tailSeconds: 5,
        monitoring: false,
      }),
    ),
  );
});

it('still starts when the rig cannot be read', async () => {
  api.rigAudioState.mockRejectedValue(new Error('offline'));
  const onStart = vi.fn(async () => {
    throw new Error('Start a preset first');
  });
  render(<ReampDialog asset={di(1)} onClose={() => {}} onStart={onStart} />);
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Start a preset first',
  );
});
