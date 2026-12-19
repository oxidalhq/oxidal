import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useDelayedFlag } from './useDelayedFlag';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('stays off for a change that is over in a moment', () => {
  const { result, rerender } = renderHook(({ on }) => useDelayedFlag(on), {
    initialProps: { on: true },
  });
  act(() => vi.advanceTimersByTime(299));
  expect(result.current).toBe(false);
  rerender({ on: false });
  act(() => vi.advanceTimersByTime(1000));
  expect(result.current).toBe(false);
});

it('turns on after the delay and off as soon as the change ends', () => {
  const { result, rerender } = renderHook(({ on }) => useDelayedFlag(on, 300), {
    initialProps: { on: true },
  });
  act(() => vi.advanceTimersByTime(300));
  expect(result.current).toBe(true);
  rerender({ on: false });
  expect(result.current).toBe(false);
});
