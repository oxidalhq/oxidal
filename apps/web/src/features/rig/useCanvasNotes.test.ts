// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { canvasNotes, saveCanvasNotes } from '../../api';
import { useCanvasNotes } from './useCanvasNotes';

vi.mock('../../api', () => ({
  canvasNotes: vi.fn(),
  saveCanvasNotes: vi.fn(),
}));

const REV = 'a'.repeat(64);
const note = (text: string) => ({
  id: 'n1',
  text,
  tone: 'paper' as const,
  x: 10,
  y: 20,
});

beforeEach(() => {
  vi.mocked(canvasNotes).mockResolvedValue({ revision: 'r1', notes: [] });
  vi.mocked(saveCanvasNotes).mockImplementation(async (_rev, update) => ({
    revision: 'r2',
    notes: update.notes,
  }));
});
afterEach(() => vi.clearAllMocks());

it('saves a moment after the last change, against the revision it read', async () => {
  const { result } = renderHook(() => useCanvasNotes(REV));
  await waitFor(() => expect(result.current.notes).toEqual([]));
  vi.useFakeTimers();
  act(() => result.current.change([note('one')]));
  act(() => result.current.change([note('one two')]));
  expect(result.current.notes).toEqual([note('one two')]);
  expect(saveCanvasNotes).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(700);
  });
  vi.useRealTimers();
  expect(saveCanvasNotes).toHaveBeenCalledTimes(1);
  expect(saveCanvasNotes).toHaveBeenCalledWith(REV, {
    expected: 'r1',
    notes: [note('one two')],
  });
});

it('shows the newer set when another screen saved first', async () => {
  const { result } = renderHook(() => useCanvasNotes(REV));
  await waitFor(() => expect(result.current.notes).toEqual([]));
  vi.mocked(saveCanvasNotes).mockRejectedValueOnce(new Error('changed'));
  vi.mocked(canvasNotes).mockResolvedValueOnce({
    revision: 'r9',
    notes: [note('from the phone')],
  });
  act(() => result.current.change([note('from here')]));
  await waitFor(
    () => expect(result.current.notes).toEqual([note('from the phone')]),
    { timeout: 2000 },
  );
  expect(result.current.error).not.toBe('');
});

it('has no notes without a playing preset', () => {
  const { result } = renderHook(() => useCanvasNotes(null));
  expect(result.current.notes).toBeNull();
  expect(canvasNotes).not.toHaveBeenCalled();
});
