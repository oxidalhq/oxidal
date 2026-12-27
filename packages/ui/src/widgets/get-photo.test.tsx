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

import { CaptureCover } from './capture-cover';
import { GetPhoto } from './get-photo';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});
const answer = (status: number) =>
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: status < 300,
      status,
      blob: () => Promise.resolve(new Blob()),
    }),
  );

it('lets a photo that failed try again once the device has it', async () => {
  localStorage.setItem('oxidal.focus.capture-artwork', 'on');
  answer(200);
  const { container } = render(
    <>
      <CaptureCover src="/photo" />
      <GetPhoto src="/photo" />
    </>,
  );
  const first = container.querySelector('[data-slot=capture-cover] img')!;
  fireEvent.error(first);
  fireEvent.click(screen.getByRole('button', { name: 'Get photo' }));
  await waitFor(() =>
    expect(container.querySelector('[data-slot=capture-cover] img')).not.toBe(
      first,
    ),
  );
  // One that has loaded is left alone.
  const second = container.querySelector('[data-slot=capture-cover] img')!;
  fireEvent.load(second);
  fireEvent.click(await screen.findByRole('button', { name: 'Get photo' }));
  await screen.findByRole('button', { name: 'Get photo' });
  expect(container.querySelector('[data-slot=capture-cover] img')).toBe(second);
});

it('says when there is no photo, and when the device could not get it', async () => {
  answer(502);
  const { unmount } = render(<GetPhoto src="/photo" />);
  fireEvent.click(screen.getByRole('button', { name: 'Get photo' }));
  expect(await screen.findByText(/Could not get the photo/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Get photo' })).toBeTruthy();
  unmount();
  answer(404);
  render(<GetPhoto src="/photo" />);
  fireEvent.click(screen.getByRole('button', { name: 'Get photo' }));
  expect(await screen.findByText(/has no photo on TONE3000/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});
