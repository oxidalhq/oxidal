// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { setBlockStyle } from '../lib/block-style';
import { FocusCard } from './focus-card';

afterEach(() => {
  cleanup();
  setBlockStyle('plain');
  localStorage.clear();
  sessionStorage.clear();
  delete document.documentElement.dataset.display;
  vi.unstubAllGlobals();
});

const card = (at: number, more = {}) => (
  <FocusCard
    name="A very long name for one capture that a flat card would cut short"
    category="Amp"
    brand="tone3000"
    drawing="amp"
    photo="/photo"
    enabled
    icon={null}
    pin={-1}
    readings={[
      { symbol: 'inputGain', label: 'In', value: '6 dB', varies: false, at },
    ]}
    {...more}
  />
);
const turn = (root: HTMLElement) =>
  [...root.querySelectorAll('[data-slot="gear-shape"] > svg:last-child > g')]
    .map((knob) => knob.getAttribute('transform')!.replace(/.*rotate/, ''))
    .join();

it('turns each knob to the control, without drawing the gear again', () => {
  setBlockStyle('gear');
  const { container, rerender } = render(card(0));
  const body = container.querySelector('[data-slot="gear-shape"] > svg')!;
  expect(turn(container)).toBe('(-135)');
  const before = body.innerHTML;
  rerender(card(1));
  expect(turn(container)).toBe('(135)');
  expect(body.innerHTML).toBe(before);
  expect(screen.getByText(/A very long name/)).toBeVisible();
  // The knob and the block's panel have the value. The label is the name.
  expect(screen.queryByText(/6 dB/)).toBeNull();
});

it('shows the picture only once it has loaded', () => {
  const images: { src: string; onload?: () => void }[] = [];
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      onload?: () => void;
      constructor() {
        images.push(this);
      }
    },
  );
  setBlockStyle('gear');
  const { container } = render(card(0.5, { photo: '/late' }));
  expect(container.querySelector('image[href="/late"]')).toBeNull();
  act(() => images.at(-1)!.onload!());
  expect(container.querySelector('image[href="/late"]')).not.toBeNull();
});

it('says Bypass in words, and keeps the full logo until it has been seen', () => {
  setBlockStyle('gear');
  const { container, unmount } = render(card(0.5, { enabled: false }));
  expect(screen.getByText('Bypass')).toBeVisible();
  expect(container.querySelector('image[href*="t3k"]')).toBeNull();
  expect(container.querySelector('image[href*="tone3000"]')).not.toBeNull();
  unmount();
  sessionStorage.setItem('oxidal.tone3000.logo-seen', 'yes');
  const next = render(card(0.5));
  expect(next.container.querySelector('image[href*="t3k"]')).not.toBeNull();
  expect(screen.queryByText('Bypass')).toBeNull();
});
