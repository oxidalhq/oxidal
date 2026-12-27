// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { ToolsList } from './FocusTools';

afterEach(cleanup);

it('opens a tool, with rig preferences as one of them', async () => {
  const choose = vi.fn();
  render(<ToolsList query="" choose={choose} />);
  expect(screen.queryByRole('switch')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Metronome' }));
  await userEvent.click(
    screen.getByRole('button', { name: 'Rig preferences' }),
  );
  expect(choose.mock.calls).toEqual([['tempo'], ['preferences']]);
});

it.each(['spillover', 'auto-discard', 'artwork'])(
  'finds rig preferences by what it holds: %s',
  (query) => {
    render(<ToolsList query={query} choose={vi.fn()} />);
    expect(
      screen.getByRole('button', { name: 'Rig preferences' }),
    ).toBeVisible();
  },
);

it('says when nothing matches', () => {
  render(<ToolsList query="zzzz" choose={vi.fn()} />);
  expect(screen.getByRole('status')).toHaveTextContent('No matching tools.');
});
