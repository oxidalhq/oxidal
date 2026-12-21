// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { GaplessManager } from './gapless-manager';
import { PresetPicker } from './preset-picker';

afterEach(cleanup);

const presets = [
  { id: 'clean', name: 'Bright clean' },
  { id: 'drive', name: 'Drive', createsRig: true },
  { id: 'bass', name: 'Bass', createsRig: true },
  { id: 'missing', name: 'Solo', disabledReason: 'Missing capture' },
];

it('keeps saved rigs selectable while reading or retrying chains', async () => {
  const user = userEvent.setup();
  const picker = {
    presets,
    onOpen: vi.fn(),
    onRetryChains: vi.fn(),
    add: vi.fn(async () => true),
  };
  const bank = (loadingChains: boolean) => (
    <GaplessManager
      entries={[]}
      onAction={vi.fn()}
      disabled={false}
      picker={{
        ...picker,
        loadingChains,
        chainError: loadingChains
          ? undefined
          : 'Could not read TONE3000 presets.',
      }}
    />
  );
  const { rerender } = render(bank(true));
  await user.click(screen.getByRole('button', { name: 'Add presets' }));
  expect(picker.onOpen).toHaveBeenCalledOnce();
  expect(screen.getByText('Reading TONE3000 presets…')).toBeVisible();
  await user.click(screen.getByRole('checkbox', { name: 'Bright clean' }));
  rerender(bank(false));
  expect(screen.getByText('Could not read TONE3000 presets.')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(picker.onRetryChains).toHaveBeenCalledOnce();
  await user.click(screen.getByRole('button', { name: 'Add 1 to the bank' }));
  expect(picker.add).toHaveBeenCalledExactlyOnceWith(['clean']);
});

it('counts only newly saved rigs and blocks unsupported presets with a reason', async () => {
  const user = userEvent.setup();
  const onAdd = vi.fn();
  render(
    <PresetPicker
      name="Gapless Bank"
      destination="bank"
      count={0}
      presets={presets}
      disabled={false}
      onClose={vi.fn()}
      onAdd={onAdd}
    />,
  );
  expect(
    screen.getByRole('checkbox', { name: /Solo.*Missing capture/ }),
  ).toBeDisabled();
  for (const name of ['Drive', 'Bright clean', 'Bass']) {
    await user.click(screen.getByRole('checkbox', { name }));
  }
  expect(
    screen.getByText(
      '2 new rigs will be saved in Mine. Originals stay unchanged.',
    ),
  ).toBeVisible();
  await user.click(
    screen.getByRole('button', { name: 'Create and add 3 to the bank' }),
  );
  expect(onAdd).toHaveBeenCalledExactlyOnceWith(['drive', 'clean', 'bass']);
});

it('keeps a single list and the original add action in the Set list picker', async () => {
  const user = userEvent.setup();
  const onAdd = vi.fn();
  render(
    <PresetPicker
      name="Friday"
      destination="set"
      count={0}
      presets={[...presets, { id: 'stage', name: 'Stage', source: 'oxidal' }]}
      disabled={false}
      onClose={vi.fn()}
      onAdd={onAdd}
    />,
  );
  expect(screen.queryByRole('combobox')).toBeNull();
  await user.click(screen.getByRole('checkbox', { name: 'Stage' }));
  await user.click(screen.getByRole('checkbox', { name: 'Drive' }));
  expect(screen.queryByText(/saved in Mine/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Add 2 to the set' }));
  expect(onAdd).toHaveBeenCalledExactlyOnceWith(['stage', 'drive']);
});
