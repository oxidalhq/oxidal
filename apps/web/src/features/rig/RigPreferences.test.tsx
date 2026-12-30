// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { RigPreferences } from './RigPreferences';
import { confirmLeavingEdits, setUnsavedGuard } from './unsavedGuard';

afterEach(() => {
  cleanup();
  localStorage.clear();
  setUnsavedGuard(null);
});

it('remembers switching and custom label size, without discarding on toggle', async () => {
  const ask = vi.fn(async () => 'stay' as const);
  setUnsavedGuard(ask);
  const { unmount } = render(<RigPreferences />);
  expect(await confirmLeavingEdits('First')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Auto-discard' }));
  fireEvent.change(screen.getByLabelText('Side labels'), {
    target: { value: 'Custom' },
  });
  fireEvent.change(screen.getByRole('slider'), { target: { value: '155' } });
  unmount();
  render(<RigPreferences />);
  expect(screen.getByRole('slider')).toHaveValue('155');
  expect(screen.getByRole('button', { name: 'Auto-discard' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await confirmLeavingEdits('Second')).toBe(true);
  expect(ask).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
  expect(await confirmLeavingEdits('Third')).toBe(false);
});
