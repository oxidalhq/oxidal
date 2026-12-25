// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { BankPrograms } from './bank-programs';
import { StageBank } from './stage-bank';

afterEach(cleanup);

it('adds only saved, unambiguous, missing entries in page order', async () => {
  const user = userEvent.setup();
  const add = vi.fn(async () => true);
  const pages = Array.from({ length: 8 }, (_, i) => ({
    title: 'Group ' + i,
    slots: ['A', 'B', 'C', 'D'].map((letter) => ({
      name: i + letter,
      opening: 'Clean',
      down: false,
      ambiguous: letter === 'D',
      revision: letter === 'C' ? undefined : i + letter,
      entry: letter === 'B' ? 'existing' : undefined,
    })),
  }));
  const read = vi.fn(async () => pages);
  render(<StageBank read={read} add={add} disabled={false} />);
  expect(read).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: /Stage 32/ }));
  expect(add).not.toHaveBeenCalled();
  await user.click(
    await screen.findByRole('button', { name: 'Add from pages 1–3 (3)' }),
  );
  expect(add).toHaveBeenCalledWith(['0A', '1A', '2A']);
  await user.click(
    await screen.findByRole('button', { name: 'Add page 8 (1)' }),
  );
  expect(add).toHaveBeenLastCalledWith(['7A']);
});

it('previews all eight pages with stable gaps and writes only on explicit save', async () => {
  const user = userEvent.setup();
  const onSave = vi.fn();
  const slots = Array.from({ length: 32 }, (_, i) =>
    i === 0 ? 'blues' : i === 31 ? 'space' : null,
  );
  render(
    <BankPrograms
      input="in"
      name="Chocolate"
      channel={1}
      disabled={false}
      rigs={[
        { id: 'space', name: 'Space' },
        { id: 'blues', name: 'Blues' },
      ]}
      profile={{
        input: 'in',
        channel: 1,
        scenes: 4,
        chocolate: true,
        entries: ['space', null, null, null],
      }}
      onSave={onSave}
      readStageLayout={async () => slots}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Preview Stage 32' }));
  expect(await screen.findByLabelText('01 · A · Program 1')).toHaveValue(
    'blues',
  );
  expect(screen.getByLabelText('01 · B · Program 2')).toHaveValue('');
  expect(screen.getByLabelText('08 · D · Program 32')).toHaveValue('space');
  expect(onSave).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Save program layout' }));
  expect(onSave).toHaveBeenCalledWith({
    input: 'in',
    channel: 1,
    scenes: 0,
    chocolate: true,
    auto_scene: true,
    entries: slots,
  });
});
