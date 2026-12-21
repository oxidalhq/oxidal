// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { act, cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';

import { RigSheet } from './rig-sheet';

afterEach(cleanup);

function Host() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>MIDI reading</button>
      {open && (
        <RigSheet title="Settings" onClose={() => setOpen(false)}>
          <p>MIDI</p>
        </RigSheet>
      )}
    </>
  );
}

it('returns focus to what opened it when it closes', async () => {
  render(<Host />);
  const opener = screen.getByRole('button', { name: 'MIDI reading' });
  opener.focus();
  act(() => opener.click());
  expect(screen.getByRole('dialog')).toBeVisible();
  act(() => screen.getByRole('button', { name: 'Close Settings' }).click());
  await act(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(opener);
});
