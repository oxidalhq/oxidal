// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { type SetListEntry, SetListPage } from './set-list-page';

afterEach(cleanup);

const entries: SetListEntry[] = [
  { id: 'a', name: 'Glass House', caption: 'Clean', state: 'ready' },
  {
    id: 'b',
    name: 'Beefy Blues Stack',
    caption: 'Blues',
    state: 'needs-tones',
  },
  { id: 'c', name: 'Warm Hour', caption: 'Jazz', state: 'needs-pack' },
  { id: 'd', name: 'Sixteenth Chop', caption: 'Funk', state: 'ready' },
];
const page = (list: SetListEntry[], over = {}) => {
  const props = {
    onAddStarter: vi.fn(),
    onPlaySet: vi.fn(),
    onFix: vi.fn(),
    onRemoveWaiting: vi.fn(),
    ...over,
  };
  render(<SetListPage entries={list} {...props} />);
  return props;
};

it('an empty list is one card with the starter, and no second heading', async () => {
  const props = page([]);
  expect(screen.getAllByRole('heading', { name: 'Set list' })).toHaveLength(1);
  expect(screen.getByText('Your set list is empty')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Play this set/ })).toBeNull();
  await userEvent.click(
    screen.getByRole('button', { name: 'Add the starter set list' }),
  );
  expect(props.onAddStarter).toHaveBeenCalledOnce();
});

it('a waiting sound keeps its place, has no number or Play, and offers its fix', async () => {
  const props = page(entries);
  expect(screen.getByText('4 sounds · 2 ready')).toBeInTheDocument();
  const rows = within(
    screen.getByRole('list', { name: 'Songs in order' }),
  ).getAllByRole('listitem');
  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringContaining('Glass House'),
    expect.stringContaining('Beefy Blues Stack'),
    expect.stringContaining('Warm Hour'),
    expect.stringContaining('Sixteenth Chop'),
  ]);
  // The second ready sound is number 2 even though two sounds sit before it.
  expect(rows[3]).toHaveTextContent('2');
  expect(
    screen.queryByRole('button', { name: 'Play from Beefy Blues Stack' }),
  ).toBeNull();
  expect(screen.getByText('Needs tones')).toBeInTheDocument();
  expect(screen.getByText('Needs an effect pack')).toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: 'Get tones for Beefy Blues Stack' }),
  );
  expect(props.onFix).toHaveBeenCalledWith(entries[1]);
  await userEvent.click(
    screen.getByRole('button', { name: 'Install pack for Warm Hour' }),
  );
  expect(props.onFix).toHaveBeenLastCalledWith(entries[2]);
  await userEvent.click(
    screen.getByRole('button', { name: 'Remove Warm Hour from the set list' }),
  );
  expect(props.onRemoveWaiting).toHaveBeenCalledWith(entries[2]);
});

it('Play this set needs one ready sound; everything else is in the menu', async () => {
  page(entries.map((e) => ({ ...e, state: 'needs-tones' as const })));
  expect(screen.getByRole('button', { name: /Play this set/ })).toBeDisabled();
  await userEvent.click(
    screen.getByRole('button', { name: 'More set list actions' }),
  );
  expect(
    screen.getAllByRole('menuitem').map((item) => item.textContent),
  ).toEqual([
    'Check set for rehearsal',
    'Manage presets',
    'Add the starter set list',
    'Add Oxidal effects tour',
    'Add Worship service',
    'Show removed',
    'Back up or load…',
  ]);
});
