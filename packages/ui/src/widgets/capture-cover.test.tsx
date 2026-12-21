// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';

import {
  CaptureArtworkSetting,
  CaptureCover,
  ToneBlock,
} from './capture-cover';

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

it('only requests artwork on opt-in, remembers it, and falls back on an error', async () => {
  const user = userEvent.setup();
  const view = (src: string) => (
    <>
      <CaptureArtworkSetting />
      <button>
        <CaptureCover src={src} />
        Amp
      </button>
    </>
  );
  const { container, rerender, unmount } = render(view('/a'));
  const toggle = () =>
    screen.getByRole('switch', { name: 'NAM block artwork' });
  expect(toggle()).not.toBeChecked();
  expect(container.querySelector('img')).toBeNull();
  await user.click(toggle());
  const image = container.querySelector('img')!;
  expect(image.parentElement).not.toBeVisible();
  fireEvent.load(image);
  expect(image.parentElement).toBeVisible();
  rerender(view('/b'));
  const replacement = container.querySelector('img')!;
  expect(replacement.parentElement).not.toBeVisible();
  fireEvent.error(replacement);
  expect(replacement.parentElement).not.toBeVisible();
  expect(screen.getByRole('button', { name: 'Amp' })).toBeVisible();
  unmount();
  const next = render(view('/a'));
  expect(toggle()).toBeChecked();
  await user.click(toggle());
  expect(next.container.querySelector('img')).toBeNull();
});

it('shows a gear icon and the primary logo without requesting a capture photo by default', () => {
  const face = (
    <ToneBlock
      src="/capture"
      label="Lake"
      format="NAM"
      enabled
      fallback={<span>Amp</span>}
    />
  );
  const first = render(face);
  expect(screen.getByRole('img', { name: 'TONE3000' })).toHaveAttribute(
    'src',
    '/brand/credits/tone3000.svg',
  );
  expect(first.container.querySelector('img[src="/capture"]')).toBeNull();
  expect(screen.getByText('Amp')).toBeVisible();
  expect(screen.getByText('Lake')).toBeVisible();
  first.unmount();
  sessionStorage.setItem('oxidal.tone3000.logo-seen', 'yes');
  render(face);
  expect(screen.getByRole('img', { name: 'TONE3000' })).toHaveAttribute(
    'src',
    '/brand/credits/t3k.svg',
  );
});
