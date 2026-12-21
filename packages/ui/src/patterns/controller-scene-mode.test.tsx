// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { BankPrograms } from './bank-programs';
import { GaplessBank } from './gapless-bank';

afterEach(cleanup);

const profile = {
  input: 'hw:Captain,0,0',
  channel: 1,
  scenes: 2,
  entries: ['first', null],
  chocolate: false,
};
const props = {
  input: profile.input,
  channel: profile.channel,
  name: 'Captain',
  disabled: false,
  rigs: [{ id: 'first', name: 'Glass' }],
};

it('starts in Manual and only saves Auto Scene when requested', async () => {
  const user = userEvent.setup();
  const onSave = vi.fn();
  render(<BankPrograms {...props} profile={profile} onSave={onSave} />);
  const save = screen.getByRole('button', { name: 'Save program layout' });
  expect(screen.getByRole('radio', { name: 'Manual' })).toBeChecked();
  expect(save).toBeDisabled();
  await user.click(screen.getByRole('radio', { name: 'Auto Scene' }));
  expect(onSave).not.toHaveBeenCalled();
  await user.click(save);
  expect(onSave).toHaveBeenCalledExactlyOnceWith({
    ...profile,
    auto_scene: true,
  });
});

it('omits auto_scene for a manual layout, a scene-only layout and a disabled layout', async () => {
  const user = userEvent.setup();
  const onSave = vi.fn();
  render(
    <BankPrograms
      {...props}
      profile={{ ...profile, auto_scene: true }}
      onSave={onSave}
    />,
  );
  const save = screen.getByRole('button', { name: 'Save program layout' });
  expect(screen.getByRole('radio', { name: 'Auto Scene' })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: 'Manual' }));
  await user.click(save);
  expect(onSave).toHaveBeenLastCalledWith(profile);
  await user.click(screen.getByRole('radio', { name: 'Auto Scene' }));
  expect(save).toBeDisabled();
  await user.selectOptions(screen.getByLabelText('Rig programs'), '0');
  expect(screen.queryByRole('radio', { name: 'Auto Scene' })).toBeNull();
  await user.click(save);
  expect(onSave).toHaveBeenLastCalledWith({ ...profile, entries: [] });
  await user.selectOptions(screen.getByLabelText('Program layout'), 'off');
  expect(screen.queryByRole('radio', { name: 'Auto Scene' })).toBeNull();
  await user.click(save);
  expect(onSave).toHaveBeenLastCalledWith(null);
});

it('keeps Chocolate rig pages and assignments independent of Auto Scene', async () => {
  const user = userEvent.setup();
  const onSave = vi.fn();
  const rigs = Array.from({ length: 9 }, (_, i) => ({
    id: String(i),
    name: 'Rig ' + i,
  }));
  const chocolate = {
    ...profile,
    scenes: 4,
    chocolate: true,
    entries: ['8', null, null, null, null, null, null, null],
  };
  render(
    <BankPrograms {...props} profile={chocolate} rigs={rigs} onSave={onSave} />,
  );
  const pages = screen.getByLabelText('Rig pages');
  expect(pages).toHaveValue('2');
  const save = screen.getByRole('button', { name: 'Save program layout' });
  expect(save).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Match bank order' }));
  expect(screen.getByLabelText('03 · D · Program 12')).toHaveValue('7');
  await user.selectOptions(pages, '1');
  await user.selectOptions(pages, '2');
  await user.click(screen.getByRole('radio', { name: 'Auto Scene' }));
  expect(screen.getByLabelText('01 · A · Program 1')).toHaveValue('0');
  expect(screen.getByLabelText('02 · A · Program 5')).toHaveValue('4');
  expect(onSave).not.toHaveBeenCalled();
  await user.click(save);
  expect(onSave).toHaveBeenLastCalledWith({
    ...chocolate,
    scenes: 0,
    auto_scene: true,
    entries: rigs.slice(0, 8).map((r) => r.id),
  });
  await user.click(screen.getByRole('radio', { name: 'Manual' }));
  await user.selectOptions(pages, '31');
  expect(screen.getByLabelText('32 · D · Program 128')).toHaveValue('');
  await user.click(save);
  expect(onSave.mock.calls.at(-1)?.[0].entries).toHaveLength(124);
  expect(onSave.mock.calls.at(-1)?.[0]).not.toHaveProperty('page_size');
});

it('omits default custom page size, groups from the first rig program and saves page size in Manual', async () => {
  const user = userEvent.setup();
  const onSave = vi.fn();
  render(
    <BankPrograms
      {...props}
      profile={{ ...profile, page_size: null }}
      onSave={onSave}
    />,
  );
  const save = screen.getByRole('button', { name: 'Save program layout' });
  const size = screen.getByLabelText('Rig switches per page');
  expect(save).toBeDisabled();
  await user.selectOptions(size, '1');
  expect(screen.getByLabelText('Page 01 · Program 3')).toHaveValue('first');
  expect(screen.getByLabelText('Page 02 · Program 4')).toHaveValue('');
  await user.click(save);
  expect(onSave).toHaveBeenLastCalledWith({ ...profile, page_size: 1 });
  await user.selectOptions(size, '128');
  await user.click(save);
  expect(onSave).toHaveBeenLastCalledWith({ ...profile, page_size: 128 });
  await user.selectOptions(size, '0');
  expect(save).toBeDisabled();
});

it('scopes Perform changes to one input and waits for its saved state', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const onRecall = vi.fn();
  const controllers = [
    {
      label: 'First',
      scenes: [],
      mode: { name: 'First', automatic: false, onChange },
    },
    {
      label: 'Second',
      scenes: [],
      mode: {
        name: 'Second',
        automatic: true,
        disabled: true,
        onChange: vi.fn(),
      },
    },
    { label: 'Third', scenes: ['Clean'] },
  ];
  render(
    <GaplessBank entries={[]} controllers={controllers} onRecall={onRecall} />,
  );
  expect(screen.getAllByRole('radiogroup')).toHaveLength(2);
  const first = within(
    screen.getByRole('radiogroup', { name: 'Scene mode for First' }),
  );
  const second = within(
    screen.getByRole('radiogroup', { name: 'Scene mode for Second' }),
  );
  expect(second.getByRole('radio', { name: 'Manual' })).toBeDisabled();
  await user.click(first.getByRole('radio', { name: 'Auto Scene' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
  expect(first.getByRole('radio', { name: 'Manual' })).toBeChecked();
  expect(second.getByRole('radio', { name: 'Auto Scene' })).toBeChecked();
  expect(onRecall).not.toHaveBeenCalled();
});
