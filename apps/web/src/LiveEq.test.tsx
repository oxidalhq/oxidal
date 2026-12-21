// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { EqState } from './generated/contract';
import { LiveEq } from './LiveEq';

afterEach(cleanup);

it('previews a dragged band before release and restores its opening value on cancellation using the confirmed revision', async () => {
  const bands = [80, 160, 500, 1500, 3500, 8000].map((freqHz) => ({
    type: 'bell',
    freqHz,
    gainDb: 0,
    q: 1,
  })) as EqState['bands'];
  const state = {
    session: 'audio',
    revision: 3,
    eq: [{ block_id: 'amp', eq: { bands, enabled: true, pre: true } }],
  };
  let finish!: () => void;
  const first = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const send = vi.fn(async (current: typeof state) => {
    await first;
    return { ...current, revision: current.revision + 1 };
  });
  const editing = vi.fn();
  render(
    <LiveEq
      blockId="amp"
      state={state}
      disabled={false}
      send={send}
      onChange={vi.fn()}
      onEditing={editing}
    />,
  );
  const handle = screen.getByRole('button', { name: /^EQ band 2,/ });
  const plot = handle.parentElement!;
  plot.setPointerCapture = vi.fn();
  vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 300, 100),
  );
  fireEvent.pointerDown(handle, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 50,
  });
  fireEvent.pointerMove(plot, { pointerId: 1, clientX: 110, clientY: 45 });
  expect(send).toHaveBeenCalledExactlyOnceWith(state, {
    kind: 'band',
    index: 2,
    band: expect.objectContaining({ gainDb: 1.5 }),
  });
  fireEvent.pointerMove(plot, { pointerId: 1, clientX: 120, clientY: 40 });
  fireEvent.pointerCancel(plot, { pointerId: 1 });
  finish();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send).toHaveBeenLastCalledWith(
    { ...state, revision: 4 },
    { kind: 'band', index: 2, band: bands[2] },
  );
  expect(editing).toHaveBeenLastCalledWith(false);
});
