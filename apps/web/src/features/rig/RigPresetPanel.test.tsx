// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import {
  midiPosition,
  recallOccurrence,
  SET_LIST_CHANGED,
  type SetOrder,
  setOrder,
} from '../../api';
import { loadPresetChoices, type PresetChoice } from '../../presetChoices';
import { RigPresetPanel } from './RigPresetPanel';
import { setUnsavedGuard } from './unsavedGuard';

vi.mock('../../presetChoices', async (actual) => ({
  ...(await actual<typeof import('../../presetChoices')>()),
  loadPresetChoices: vi.fn(),
}));

vi.mock('../../api', async (actual) => ({
  ...(await actual<typeof import('../../api')>()),
  setOrder: vi.fn(),
  midiPosition: vi.fn(),
  recallOccurrence: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const choice = (name: string) =>
  ({
    kind: 'scenes',
    revision: name,
    name,
    inSetList: true,
  }) as unknown as PresetChoice;

it('reloads the set list after an edit made elsewhere', async () => {
  vi.mocked(setOrder).mockRejectedValue(new Error('offline'));
  vi.mocked(midiPosition).mockRejectedValue(new Error('offline'));
  const load = vi.mocked(loadPresetChoices);
  load.mockResolvedValueOnce({
    items: [choice('Warm Hour'), choice('Empty preset')],
    error: '',
  });
  render(<RigPresetPanel playingKey="" disabled={false} onSelect={() => {}} />);
  expect(await screen.findAllByText('Empty preset')).not.toHaveLength(0);

  load.mockResolvedValueOnce({ items: [choice('Warm Hour')], error: '' });
  await act(async () => {
    window.dispatchEvent(new Event(SET_LIST_CHANGED));
  });
  expect(load).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Empty preset')).toBeNull();
});

const entry = (id: string, revision: string, name: string) => ({
  content: 'c',
  name,
  entry: { id, preset: { kind: 'rig', id: revision }, settings: {} },
});

it('shows a repeated entry twice, in set order, and opens that entry', async () => {
  vi.mocked(loadPresetChoices).mockResolvedValue({
    items: [choice('Warm Hour'), choice('Showcase')],
    error: '',
  });
  vi.mocked(setOrder).mockResolvedValue({
    revision: 'r1',
    entries: [
      entry('e1', 'Showcase', 'Showcase'),
      entry('e2', 'Warm Hour', 'Warm Hour'),
      entry('e3', 'Showcase', 'Showcase'),
    ],
  } as unknown as SetOrder);
  vi.mocked(midiPosition).mockResolvedValue({
    length: 3,
    index: 2,
    occurrence: entry('e3', 'Showcase', 'Showcase'),
  } as never);
  vi.mocked(recallOccurrence).mockResolvedValue();
  const onSelect = vi.fn();
  render(
    <RigPresetPanel
      playingKey="scenes:Showcase"
      disabled={false}
      onSelect={onSelect}
    />,
  );
  const set = await screen.findByRole('region', { name: 'Set list' });
  expect(await within(set).findByText('Set list · 3 of 3')).toBeTruthy();
  const rows = within(set).getAllByRole('button');
  expect(rows.map((r) => r.textContent?.slice(0, 2))).toEqual([
    '1S',
    '2W',
    '3S',
  ]);
  expect(rows[0]!.getAttribute('aria-current')).toBeNull();
  expect(rows[2]!.getAttribute('aria-current')).toBe('true');

  await act(async () => fireEvent.click(rows[0]!));
  expect(recallOccurrence).toHaveBeenCalledWith('e1', 'r1', false);
  expect(onSelect).not.toHaveBeenCalled();

  // With unsaved edits the player answers first, and the device hears the yes.
  const answers = ['stay', 'discard'] as const;
  let asked = 0;
  setUnsavedGuard(async () => answers[asked++]!);
  vi.mocked(recallOccurrence).mockClear();
  await act(async () => fireEvent.click(rows[0]!));
  expect(recallOccurrence).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(rows[0]!));
  expect(recallOccurrence).toHaveBeenCalledWith('e1', 'r1', true);
  setUnsavedGuard(null);
});
