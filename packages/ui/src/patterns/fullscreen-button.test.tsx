// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { FullscreenContext } from '../lib/fullscreen';
import { FullscreenButton } from './fullscreen-button';

it('may leave out the way into full screen, never the way out', () => {
  const button = (on: boolean) => (
    <FullscreenContext.Provider value={{ on, toggle: vi.fn() }}>
      <FullscreenButton offClassName="max-md:hidden" />
    </FullscreenContext.Provider>
  );
  const { rerender } = render(button(false));
  expect(screen.getByRole('button', { name: 'Full screen' })).toHaveClass(
    'max-md:hidden',
  );
  rerender(button(true));
  expect(
    screen.getByRole('button', { name: 'Exit full screen' }),
  ).not.toHaveClass('max-md:hidden');
});
