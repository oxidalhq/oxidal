// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { recallOccurrence, type SetOrder, setOrder } from '../../api';
import { FocusSetPads } from './FocusStagePads';

vi.mock('../../api', () => ({ setOrder: vi.fn(), recallOccurrence: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function order(count = 2): SetOrder {
  return {
    revision: 'first',
    entries: Array.from({ length: count }, (_, i) => ({
      content: 'same-revision',
      name: 'Same song',
      entry: {
        id: 'entry-' + (i + 1),
        preset: { kind: 'rig', id: 'same-preset' },
        settings: { scene: 'scene-' + (i + 1) },
      },
    })),
    waiting: [{ slot: 1, sound: 'unavailable', name: 'Missing' }],
  };
}

it('numbers only ready entries and recalls the requested repeat against the displayed order', async () => {
  vi.mocked(setOrder).mockResolvedValue(order());
  vi.mocked(recallOccurrence).mockResolvedValue();
  const view = render(
    <FocusSetPads active="entry-1" disabled={false}>
      Mine
    </FocusSetPads>,
  );
  const first = await screen.findByRole('button', { name: '1 · Same song' });
  const second = screen.getByRole('button', { name: '2 · Same song' });
  expect(first).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByRole('button')).toHaveLength(2);
  fireEvent.click(second);
  expect(recallOccurrence).toHaveBeenCalledExactlyOnceWith('entry-2', 'first');
  expect(first).toBeDisabled();
  expect(second).toHaveAttribute('aria-pressed', 'false');
  await vi.waitFor(() => expect(second).toBeEnabled());
  view.rerender(
    <FocusSetPads active="entry-2" disabled>
      Mine
    </FocusSetPads>,
  );
  expect(second).toHaveAttribute('aria-pressed', 'true');
  expect(second).toBeDisabled();
});

it('refreshes a refused order without replaying a different entry by position', async () => {
  vi.mocked(setOrder)
    .mockResolvedValueOnce(order())
    .mockResolvedValueOnce({ revision: 'changed', entries: [] });
  vi.mocked(recallOccurrence).mockRejectedValueOnce(
    new Error('Set order changed'),
  );
  render(<FocusSetPads disabled={false}>Mine</FocusSetPads>);
  fireEvent.click(await screen.findByRole('button', { name: '2 · Same song' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByText('Mine')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh Set list' }));
  expect(await screen.findByText('Mine')).toBeVisible();
  expect(recallOccurrence).toHaveBeenCalledTimes(1);
});

it('opens the bank with the confirmed entry and browses without recalling', async () => {
  vi.mocked(setOrder).mockResolvedValue(order(11));
  render(
    <FocusSetPads active="entry-11" disabled={false}>
      Mine
    </FocusSetPads>,
  );
  expect(
    await screen.findByRole('button', { name: '11 · Same song' }),
  ).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Previous bank' }));
  expect(screen.getByRole('button', { name: '1 · Same song' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Next bank' }));
  expect(screen.getByRole('button', { name: '11 · Same song' })).toBeVisible();
  expect(recallOccurrence).not.toHaveBeenCalled();
});
