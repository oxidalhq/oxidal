// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { BlockSummary } from './block-summary';

afterEach(cleanup);

const long = {
  short: 'It repeats what you play.',
  full: 'It repeats what you play. Turn Time for slower echoes.',
};

it('shows the full text on hover and lets it go', async () => {
  render(<BlockSummary summary={long} />);
  const line = screen.getByRole('button', { name: long.short });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.pointerEnter(line, { pointerType: 'mouse' });
  expect(await screen.findByRole('dialog')).toHaveTextContent(long.full);
  fireEvent.pointerLeave(line, { pointerType: 'mouse' });
  await expect
    .poll(() => screen.queryByRole('dialog'), { timeout: 3000 })
    .toBeNull();
});

it('opens and closes the same text with a tap', () => {
  render(<BlockSummary summary={long} />);
  const line = screen.getByRole('button', { name: long.short });
  fireEvent.click(line);
  expect(screen.getByRole('dialog')).toHaveTextContent(long.full);
  fireEvent.click(line);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('stays plain text when nothing is left out', () => {
  render(<BlockSummary summary={{ short: 'A reverb', full: 'A reverb' }} />);
  expect(screen.getByText('A reverb')).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
});
