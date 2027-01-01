// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import {
  type LibraryCatalog,
  recallOccurrence,
  type SetOrder,
  setOrder,
} from '../../api';
import { SetOrderList } from './SetOrderList';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  chordSheets: vi.fn(async () => ({ sheets: [], next: null })),
  mediaLibrary: vi.fn(async () => ({ assets: [] })),
  presetVersions: vi.fn(async () => Promise.reject(new Error('offline'))),
  recallOccurrence: vi.fn(),
  rigDocument: vi.fn(async () => Promise.reject(new Error('offline'))),
  setOrder: vi.fn(),
}));
vi.mock('./oxidal/useOxidalSounds', () => ({
  useOxidalSounds: () => ({ items: [], facts: {} }),
}));
afterEach(cleanup);

it('asks before a set entry replaces unsaved edits, then opens it', async () => {
  vi.mocked(setOrder).mockResolvedValue({
    revision: 'r1',
    entries: [
      {
        entry: {
          id: 'e1',
          preset: { kind: 'rig', id: 'warm' },
          settings: {},
        },
        content: 'warm',
        name: 'Warm lead',
      },
    ],
    waiting: [],
  } as unknown as SetOrder);
  vi.mocked(recallOccurrence)
    .mockRejectedValueOnce(
      new Error(
        'The playing preset has unsaved changes. Save or discard them first.',
      ),
    )
    .mockResolvedValue();
  const onPlay = vi.fn();
  render(
    <SetOrderList
      catalog={{ items: [] } as unknown as LibraryCatalog}
      connected
      onChanged={vi.fn()}
      onPlay={onPlay}
      onOpenRig={vi.fn()}
      onAddStarter={vi.fn()}
      menu={() => null}
      onReady={vi.fn()}
    />,
  );
  fireEvent.click(
    (await screen.findAllByRole('button', { name: /^Play/ }))[0]!,
  );
  const question = await screen.findByRole('dialog');
  expect(question).toHaveTextContent('Opening Warm lead will discard them.');
  expect(onPlay).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Discard and open' }));
  await vi.waitFor(() => expect(onPlay).toHaveBeenCalledOnce());
  expect(recallOccurrence).toHaveBeenLastCalledWith('e1', 'r1', true);
});
