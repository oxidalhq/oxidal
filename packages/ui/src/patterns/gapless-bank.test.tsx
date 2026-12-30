// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { GaplessBank, type GaplessEntry } from './gapless-bank';
import { GaplessManager } from './gapless-manager';

afterEach(cleanup);

const entries: GaplessEntry[] = [
  { id: 'first', name: 'Blues', state: 'playing' },
  { id: 'second', name: 'Heavy', state: 'ready' },
  { id: 'third', name: 'Ambient', state: 'waiting', reason: 'No room' },
  { id: 'fourth', name: 'Acoustic', state: 'failed', reason: 'Missing model' },
  { id: 'fifth', name: 'Clean', scene: 'Chime', state: 'ready' },
  { id: 'sixth', name: 'Swell', state: 'preparing' },
];

const button = (name: RegExp) => screen.getByRole('button', { name });

it('only requests confirmed ready entries and waits for the actual playing state', async () => {
  const onRecall = vi.fn();
  const { rerender } = render(
    <GaplessBank entries={entries} onRecall={onRecall} />,
  );
  expect(button(/Blues Playing/)).toBeDisabled();
  expect(button(/Ambient Not loaded · No room/)).toBeDisabled();
  expect(button(/Acoustic Unavailable · Missing model/)).toBeDisabled();
  button(/Heavy Ready/).focus();
  await userEvent.keyboard('{Enter}');
  expect(onRecall).toHaveBeenCalledExactlyOnceWith('second');
  expect(button(/Blues/)).toHaveAttribute('aria-pressed', 'true');
  rerender(<GaplessBank entries={entries} onRecall={onRecall} disabled />);
  expect(button(/Heavy Ready/)).toBeDisabled();
  rerender(
    <GaplessBank
      entries={[{ id: 'second', name: 'Heavy', state: 'playing' }]}
      onRecall={onRecall}
    />,
  );
  expect(button(/Heavy Playing/)).toHaveAttribute('aria-pressed', 'true');
});

it('keeps on-screen paging local and clamps a page when the list shrinks', async () => {
  const onRecall = vi.fn();
  const { rerender } = render(
    <GaplessBank entries={entries} onRecall={onRecall} />,
  );
  expect(button(/Previous bank page/)).toBeDisabled();
  await userEvent.click(button(/Next bank page/));
  expect(button(/Next bank page/)).toBeDisabled();
  expect(button(/Swell Preparing/)).toBeDisabled();
  expect(onRecall).not.toHaveBeenCalled();
  await userEvent.click(button(/Clean Chime/));
  expect(onRecall).toHaveBeenCalledExactlyOnceWith('fifth');
  rerender(<GaplessBank entries={entries.slice(0, 1)} onRecall={onRecall} />);
  expect(button(/Blues Playing/)).toBeVisible();
});

it('finds a starting scene regardless of page and shows a real empty state', async () => {
  const onRecall = vi.fn();
  const { rerender } = render(
    <GaplessBank entries={entries} onRecall={onRecall} />,
  );
  const search = screen.getByRole('searchbox');
  await userEvent.type(search, 'CHIME');
  expect(button(/Clean Chime Ready/)).toBeVisible();
  await userEvent.type(search, 'x');
  expect(screen.getByRole('status')).toHaveTextContent('No matching rigs.');
  await userEvent.clear(search);
  rerender(<GaplessBank entries={[]} onRecall={onRecall} />);
  expect(screen.getByRole('status')).toHaveTextContent('Add rigs in Library');
  expect(onRecall).not.toHaveBeenCalled();
});

it('delegates remembered visibility to the host and leaves controller bindings alone', async () => {
  const onRecall = vi.fn();
  const onCollapsedChange = vi.fn();
  const props = { entries, onRecall, onCollapsedChange };
  const { rerender } = render(<GaplessBank {...props} collapsed />);
  expect(screen.queryByText('Blues')).toBeNull();
  await userEvent.click(button(/Gapless Bank/));
  expect(onCollapsedChange).toHaveBeenCalledExactlyOnceWith(false);
  rerender(<GaplessBank {...props} collapsed={false} />);
  expect(button(/Blues Playing/)).toBeVisible();
  expect(onRecall).not.toHaveBeenCalled();
});

it('moves entries by stable identity with arrows and locks sorting during search', async () => {
  const user = userEvent.setup();
  const act = vi.fn();
  render(
    <GaplessManager
      entries={Array.from({ length: 21 }, (_, index) => ({
        id: 'id-' + index,
        name: 'Rig ' + index,
        source: 'Mine',
        pinned: false,
        scenes: [],
        state: 'waiting',
      }))}
      disabled={false}
      onAction={act}
    />,
  );
  const handle = button(/Move Rig 0, position 1 of 21/);
  handle.focus();
  await user.keyboard('{ArrowUp}{ArrowDown}');
  expect(act).toHaveBeenCalledExactlyOnceWith('id-0', { kind: 'move', by: 1 });
  await user.type(screen.getByRole('searchbox'), 'Rig 0');
  const filtered = button(/Move Rig 0, position/);
  expect(filtered).toHaveAttribute('aria-disabled', 'true');
  filtered.focus();
  await user.keyboard('{ArrowDown}');
  expect(act).toHaveBeenCalledOnce();
});
