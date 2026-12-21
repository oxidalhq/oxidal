// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useRest } from './use-rest';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete document.documentElement.dataset.display;
});

function Panel({ enabled = true, onPress = () => {} }) {
  const rest = useRest<HTMLElement>(enabled, 1000);
  return (
    <section aria-label="Dock" {...rest}>
      <button onClick={onPress}>Save as</button>
    </section>
  );
}

it('rests after a quiet spell and wakes on focus', () => {
  render(<Panel />);
  const dock = screen.getByRole('region', { name: 'Dock' });
  expect(dock).not.toHaveAttribute('data-resting');
  act(() => vi.advanceTimersByTime(1100));
  expect(dock).toHaveAttribute('data-resting');
  act(() => screen.getByRole('button').focus());
  expect(dock).not.toHaveAttribute('data-resting');
});

it('never rests while switched off or on e-paper', () => {
  const { rerender } = render(<Panel enabled={false} />);
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByRole('region')).not.toHaveAttribute('data-resting');
  document.documentElement.dataset.display = 'epaper';
  rerender(<Panel />);
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByRole('region')).not.toHaveAttribute('data-resting');
});

it('only wakes on the first touch, without pressing', () => {
  const onPress = vi.fn();
  render(<Panel onPress={onPress} />);
  act(() => vi.advanceTimersByTime(1100));
  const button = screen.getByRole('button');
  fireEvent.pointerDown(button, { pointerType: 'touch' });
  fireEvent.click(button);
  expect(onPress).not.toHaveBeenCalled();
  fireEvent.pointerDown(button, { pointerType: 'touch' });
  fireEvent.click(button);
  expect(onPress).toHaveBeenCalledTimes(1);
});
