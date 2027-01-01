// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { CompactRig } from './compact-rig';
import { rigFigures } from './rig-figures';

afterEach(cleanup);

it('matches the side readings and opens the three phone controls', async () => {
  const user = userEvent.setup();
  const guitar = vi.fn();
  const levels = vi.fn();
  const processing = vi.fn();
  const { left, right } = rigFigures(-12, -6.4, { readings: {} });
  const props = {
    className: 'focus-peaks',
    input: [null, -12],
    output: [-12, -6.4],
    cpu: 40,
    dsp: 38.8,
    guitar,
    levels,
    processing,
  };
  const { rerender } = render(<CompactRig {...props} />);
  expect(right[0]?.value).toBe('−6.4 dBFS');
  await user.click(screen.getByText('IN ' + left[0]?.value));
  await user.click(screen.getByText('DSP 39%'));
  await user.click(screen.getByText('OUT ' + right[0]?.value));
  for (const open of [guitar, processing, levels])
    expect(open).toHaveBeenCalledOnce();
  rerender(<CompactRig {...props} muted input={[null, NaN]} />);
  expect(screen.getByText('IN —')).toBeVisible();
  expect(screen.getByText('OUT Muted')).toBeVisible();
});

it('says what the footswitch does, and opens the fix for a problem', async () => {
  const fix = vi.fn();
  const open = vi.fn();
  const props = {
    className: 'focus-peaks',
    guitar: open,
    levels: open,
    processing: open,
  };
  const { rerender } = render(
    <CompactRig {...props} notice={{ text: 'Press C again for rigs' }} />,
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'Press C again for rigs',
  );
  expect(screen.getAllByRole('button')).toHaveLength(3);
  rerender(
    <CompactRig
      {...props}
      notice={{ text: 'MIDI not connected', onFix: fix }}
    />,
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'MIDI not connected' }),
  );
  expect(fix).toHaveBeenCalledOnce();
  rerender(<CompactRig {...props} />);
  expect(screen.queryByRole('status')).toBeNull();
});
