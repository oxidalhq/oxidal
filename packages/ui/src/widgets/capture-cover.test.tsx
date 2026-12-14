import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';

import { CaptureArtworkSetting, CaptureCover } from './capture-cover';

afterEach(() => {
  cleanup();
  localStorage.clear();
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
