// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { type LibraryCatalog, libraryCatalog, setOrder } from './api';
import { LibraryManagement } from './LibraryManagement';
vi.mock('./presetChoices', () => ({
  playScenes: vi.fn(),
  playTone3000: vi.fn(),
}));
// The starter saves what is ready on the unit; that is the device's business.
vi.mock('./features/library/oxidal/readySounds', () => ({
  unsavedReadySounds: vi.fn(async () => []),
  saveReadySound: vi.fn(),
}));
vi.mock('./api', () => ({
  libraryCatalog: vi.fn(),
  setOrder: vi.fn(),
  removalPreview: vi.fn(),
  removePreset: vi.fn(),
}));
const first = {
  kind: 'owned' as const,
  id: 'a'.repeat(64),
  name: 'First amp',
  source_name: 'First amp',
  archived: false,
  origin: 'mine' as const,
  in_set_list: true,
};
const second = {
  kind: 'rig' as const,
  id: 'b'.repeat(64),
  name: 'Second rig',
  source_name: 'Second rig',
  archived: false,
  origin: 'mine' as const,
  in_set_list: true,
};
const outside = {
  kind: 'rig' as const,
  id: 'c'.repeat(64),
  name: 'Spare rig',
  source_name: 'Spare rig',
  archived: false,
  origin: 'mine' as const,
  in_set_list: false,
};
const example = {
  kind: 'rig' as const,
  id: 'd'.repeat(64),
  name: 'Slow Weather',
  source_name: 'Slow Weather',
  archived: false,
  origin: 'oxidal_example' as const,
  in_set_list: false,
};
const catalog: LibraryCatalog = {
  revision: 'confirmed',
  items: [first, second, outside, example],
};
beforeEach(() => {
  vi.mocked(libraryCatalog).mockResolvedValue(catalog);
  // Without the performance order the page shows the plain list.
  vi.mocked(setOrder).mockRejectedValue(new Error('offline'));
  vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
async function view() {
  const { container } = render(
    <LibraryManagement connected={true} onChanged={vi.fn()} />,
  );
  const handle = await screen.findByRole('button', { name: 'Drag Second rig' });
  handle.setPointerCapture = vi.fn();
  container
    .querySelectorAll<HTMLElement>('[data-library-entry]')
    .forEach((row, index) => {
      row.getBoundingClientRect = () => ({
        top: index * 100,
        bottom: index * 100 + 100,
        height: 100,
        left: 0,
        right: 400,
        width: 400,
        x: 0,
        y: index * 100,
        toJSON: () => ({}),
      });
    });
  container.querySelector<HTMLElement>('.set-list')!.getBoundingClientRect =
    () => ({
      top: 0,
      bottom: 400,
      height: 400,
      left: 0,
      right: 400,
      width: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
  return handle;
}
it('keyboard movement uses the confirmed set-list revision across preset kinds', async () => {
  const handle = await view();
  fireEvent.keyDown(handle, { key: 'ArrowUp' });
  expect(libraryCatalog).toHaveBeenCalledWith({
    expected_revision: 'confirmed',
    entry_kind: 'rig',
    id: second.id,
    action: { kind: 'move', up: true },
  });
  await act(async () => {
    await Promise.resolve();
  });
});
async function openMenu() {
  await userEvent.click(
    await screen.findByRole('button', { name: 'More set list actions' }),
  );
}
it('offers a streamed library backup without account sessions', async () => {
  await view();
  await openMenu();
  const link = screen.getByRole('menuitem', { name: 'Download backup' });
  expect(link).toHaveAttribute('href', '/api/v1/backup/library');
  expect(link).toHaveAttribute(
    'title',
    expect.stringMatching(
      /Account sign-in and diagnostic history stay on this unit/,
    ),
  );
});
it('touch needs a hold and does not reorder when the gesture moves before it', async () => {
  const handle = await view();
  vi.useFakeTimers();
  fireEvent.pointerDown(handle, {
    button: 0,
    pointerId: 1,
    isPrimary: true,
    pointerType: 'touch',
    clientX: 20,
    clientY: 150,
  });
  fireEvent.pointerMove(handle, {
    pointerId: 1,
    isPrimary: true,
    pointerType: 'touch',
    clientX: 20,
    clientY: 20,
  });
  act(() => vi.advanceTimersByTime(400));
  fireEvent.pointerUp(handle, { pointerId: 1, pointerType: 'touch' });
  expect(vi.mocked(libraryCatalog).mock.calls.filter((c) => c[0])).toHaveLength(
    0,
  );
});
it('a held touch sends one identity-based drop when released', async () => {
  const handle = await view();
  vi.useFakeTimers();
  fireEvent.pointerDown(handle, {
    button: 0,
    pointerId: 1,
    isPrimary: true,
    pointerType: 'touch',
    clientX: 20,
    clientY: 150,
  });
  act(() => vi.advanceTimersByTime(400));
  fireEvent.pointerMove(handle, {
    pointerId: 1,
    isPrimary: true,
    pointerType: 'touch',
    clientX: 20,
    clientY: 20,
  });
  expect(vi.mocked(libraryCatalog).mock.calls.filter((c) => c[0])).toHaveLength(
    0,
  );
  fireEvent.pointerUp(handle, { pointerId: 1, pointerType: 'touch' });
  expect(libraryCatalog).toHaveBeenCalledWith({
    expected_revision: 'confirmed',
    entry_kind: 'rig',
    id: second.id,
    action: { kind: 'place', before: { kind: first.kind, id: first.id } },
  });
  await act(async () => {
    await Promise.resolve();
  });
});

it('lists only set-list members, numbered, and keeps the rest of Mine in its own group', async () => {
  await view();
  expect(screen.getByLabelText('Set-list position 1')).toHaveTextContent(
    '1 · PC 1',
  );
  expect(screen.queryByRole('heading', { name: 'Spare rig' })).toBeNull();
  // A read-only Oxidal sound that is not in the set list is not shown here.
  expect(screen.queryByText('Slow Weather')).toBeNull();
  // Presets that are not in the set list are under Manage presets.
  await openMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Manage presets' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Show' }));
  vi.mocked(libraryCatalog).mockResolvedValueOnce(catalog);
  vi.mocked(libraryCatalog).mockResolvedValueOnce({
    ...catalog,
    revision: 'next',
    items: [first, second, { ...outside, in_set_list: true }, example],
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Add Spare rig to the set list' }),
  );
  expect(
    await screen.findByText('Added to the set list as #3.'),
  ).toBeInTheDocument();
  expect(libraryCatalog).toHaveBeenCalledWith({
    expected_revision: 'confirmed',
    entry_kind: 'rig',
    id: outside.id,
    action: { kind: 'set_list', member: true },
  });
});
it('returns focus to the set-list row after keyboard review without changing it', async () => {
  await view();
  const user = userEvent.setup();
  const trigger = screen.getByRole('button', { name: 'More for Second rig' });
  trigger.focus();
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(
    vi.mocked(libraryCatalog).mock.calls.every(([update]) => !update),
  ).toBe(true);
});
it('the ⋯ menu removes a preset from the set list and keeps it in Mine', async () => {
  await view();
  await userEvent.click(
    screen.getByRole('button', { name: 'More for Second rig' }),
  );
  expect(
    screen.getAllByRole('menuitem').map((item) => item.textContent),
  ).toEqual(['Open', 'Duplicate', 'Remove from set list', 'MIDI']);
  vi.mocked(libraryCatalog).mockResolvedValueOnce(catalog);
  vi.mocked(libraryCatalog).mockResolvedValueOnce({
    ...catalog,
    items: [first, { ...second, in_set_list: false }, outside, example],
  });
  fireEvent.click(
    screen.getByRole('menuitem', { name: 'Remove from set list' }),
  );
  expect(
    await screen.findByText(
      'Removed Second rig from the set list. It stays in Mine.',
    ),
  ).toBeInTheDocument();
  await openMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Manage presets' }));
  expect(
    await screen.findByText('Not in the set list (2)'),
  ).toBeInTheDocument();
});
it('Add the starter set list adds every sound, saved or waiting, after the existing entries', async () => {
  await view();
  // Only the starter's own reads, whatever the earlier tests queued.
  vi.mocked(libraryCatalog).mockReset();
  const saved = { ...example, name: 'Glass House', source_name: 'Glass House' };
  vi.mocked(libraryCatalog).mockResolvedValueOnce({
    ...catalog,
    items: [first, second, saved],
  });
  vi.mocked(libraryCatalog).mockResolvedValueOnce({
    ...catalog,
    items: [first, second, saved],
  });
  vi.mocked(libraryCatalog).mockResolvedValueOnce({
    ...catalog,
    starter_offered: true,
    items: [first, second, { ...saved, in_set_list: true }],
  });
  const order = (entries: number, waiting: number) =>
    ({
      revision: 'confirmed',
      entries: Array.from({ length: entries }),
      waiting: Array.from({ length: waiting }),
    }) as never;
  vi.mocked(setOrder)
    .mockResolvedValueOnce(order(2, 0))
    .mockResolvedValueOnce(order(3, 15));
  await openMenu();
  fireEvent.click(
    screen.getByRole('menuitem', { name: 'Add the starter set list' }),
  );
  expect(
    await screen.findByText(
      /Starter set list added: 16 sounds after your 2 existing entries\. Nothing was replaced\. 15 are waiting for tones or an effect pack\./,
    ),
  ).toBeInTheDocument();
  const sent = vi
    .mocked(libraryCatalog)
    .mock.calls.map(([update]) => update)
    .find((update) => update?.action.kind === 'starter');
  expect(sent).toMatchObject({
    expected_revision: 'confirmed',
    action: {
      kind: 'starter',
      entries: [{ kind: 'rig', id: example.id }],
    },
  });
  const action = sent!.action as unknown as {
    waiting: { sound: string; after: unknown; saved_names: string[] }[];
  };
  // All sixteen starter sounds go: one saved, fifteen waiting, in order.
  expect(action.waiting).toHaveLength(15);
  expect(action.waiting[0]).toMatchObject({
    sound: 'CR-02',
    after: { kind: 'rig', id: example.id },
  });
  expect(action.waiting.every((w) => w.saved_names.length > 0)).toBe(true);
});
it('a sound waiting on the unit shows in the list, cannot play, and can be taken out', async () => {
  const waiting = [{ sound: 'CL-13', name: 'Glass House', slot: 0 }];
  vi.mocked(setOrder).mockReset();
  vi.mocked(setOrder).mockResolvedValue({
    revision: 'confirmed',
    entries: [],
    waiting,
  } as never);
  render(<LibraryManagement connected={true} onChanged={vi.fn()} />);
  expect(await screen.findByText('Glass House')).toBeInTheDocument();
  expect(screen.getByText('1 sound · 0 ready')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Play this set/ })).toBeDisabled();
  expect(screen.queryByText('Your set list is empty')).toBeNull();
  vi.mocked(setOrder).mockResolvedValue({
    revision: 'next',
    entries: [],
    waiting: [],
  } as never);
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Remove Glass House from the set list',
    }),
  );
  expect(await screen.findByText('Your set list is empty')).toBeInTheDocument();
  expect(libraryCatalog).toHaveBeenCalledWith({
    expected_revision: 'confirmed',
    action: { kind: 'drop_waiting', sound: 'CL-13' },
  });
});
