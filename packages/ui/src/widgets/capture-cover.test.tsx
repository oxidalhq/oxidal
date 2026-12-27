// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';

import {
  BlockPicturesButton,
  CaptureArtworkSetting,
  CaptureCover,
} from './capture-cover';
import { FocusCard } from './focus-card';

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
  const toggle = () => screen.getByRole('switch', { name: 'Block pictures' });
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
    <FocusCard
      photo="/capture"
      name="Lake"
      category="Amp"
      brand="tone3000"
      enabled
      pin={-1}
      icon={<span>Icon</span>}
    />
  );
  const first = render(face);
  expect(screen.getByRole('img', { name: 'TONE3000' })).toHaveAttribute(
    'src',
    '/brand/credits/tone3000.svg',
  );
  expect(first.container.querySelector('img[src="/capture"]')).toBeNull();
  expect(screen.getByText('Icon')).toBeVisible();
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

it('turns pictures on from the canvas button and gives each effect its pedal', async () => {
  const user = userEvent.setup();
  const { container } = render(
    <>
      <BlockPicturesButton />
      <CaptureArtworkSetting />
      <FocusCard
        name="Oxidal Echo"
        brand="oxidal"
        art="echo"
        drawing="delay"
        enabled
        icon={null}
        pin={-1}
      />
      <FocusCard
        name="Compressor"
        brand="lv2"
        drawing="comp"
        enabled
        icon={null}
        pin={-1}
      />
    </>,
  );
  const button = screen.getByRole('button', { name: 'Block pictures' });
  expect(button).toHaveAttribute('aria-pressed', 'false');
  expect(container.querySelector('[data-art]')).toBeNull();
  await user.click(button);
  expect(button).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('switch', { name: 'Block pictures' })).toBeChecked();
  expect(
    [...container.querySelectorAll('[data-art] img')].map((image) =>
      image.getAttribute('src'),
    ),
  ).toEqual(['/brand/effects/echo.webp', '/brand/effects/lv2.webp']);
  expect(
    container.querySelector('[data-art="lv2"] [data-glyph="comp"]'),
  ).not.toBeNull();
});
