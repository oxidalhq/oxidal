// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen, within } from '@testing-library/react';
import { type ReactNode, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { FocusNavigation } from './focus-navigation';
import { NowPlayingCard } from './now-playing-card';

beforeEach(() => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: query.includes('max-width'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Screen({ children }: { children?: ReactNode }) {
  const [identity, setIdentity] = useState<HTMLElement | null>(null);
  return (
    <>
      <FocusNavigation
        identity={setIdentity}
        actions={() => {}}
        extras={() => {}}
        health={null}
        onNavigate={() => {}}
        onSearch={() => {}}
        muted={false}
        onMute={() => {}}
        menu={[]}
      />
      {identity && createPortal(<button>Lake</button>, identity)}
      {children}
    </>
  );
}

it('holds the preset and its menu, and returns them to the header without it', () => {
  const scene = <button>Clean</button>;
  const { rerender } = render(
    <Screen>
      <NowPlayingCard>{scene}</NowPlayingCard>
    </Screen>,
  );
  const card = () => within(screen.getByRole('group', { name: 'Now playing' }));
  const header = () => within(screen.getByRole('banner'));
  expect(card().getByRole('button', { name: 'Lake' })).toBeVisible();
  expect(card().getByRole('button', { name: 'Clean' })).toBeVisible();
  expect(card().getByRole('button', { name: 'Preset actions' })).toBeVisible();
  expect(header().queryByRole('button', { name: 'Lake' })).toBeNull();

  // An open panel leaves only the preset in the card.
  rerender(
    <Screen>
      <NowPlayingCard folded>{scene}</NowPlayingCard>
    </Screen>,
  );
  expect(card().getByRole('button', { name: 'Lake' })).toBeVisible();
  expect(card().queryByRole('button', { name: 'Clean' })).toBeNull();
  expect(
    header().getByRole('button', { name: 'Preset actions' }),
  ).toBeVisible();

  rerender(<Screen />);
  expect(header().getByRole('button', { name: 'Lake' })).toBeVisible();
  expect(
    screen.getAllByRole('button', { name: 'Preset actions' }),
  ).toHaveLength(1);
});
