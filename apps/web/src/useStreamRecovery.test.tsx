// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { MonitorReading } from './monitorFeed';
import { useStreamRecovery } from './useStreamRecovery';

const feed = vi.hoisted(() => ({
  send: (() => {}) as (reading: Partial<MonitorReading>) => void,
}));
vi.mock('./monitorFeed', () => ({
  useMonitorReadings: (_: null, on: (reading: object) => void) => {
    feed.send = on;
  },
}));
let hidden = false;
function show(next: boolean) {
  hidden = !next;
  document.dispatchEvent(new Event('visibilitychange'));
}
beforeEach(() => {
  hidden = false;
  vi.useFakeTimers();
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('reopens the stream once readings come back after a gap', () => {
  const reopen = vi.fn();
  renderHook(() => useStreamRecovery({ current: reopen }));
  feed.send({ disconnected: false });
  feed.send({ disconnected: true });
  feed.send({ disconnected: true });
  expect(reopen).not.toHaveBeenCalled();
  feed.send({ disconnected: false });
  feed.send({ disconnected: false });
  expect(reopen).toHaveBeenCalledOnce();
});
it('reopens after the phone slept, not after a glance away', () => {
  const reopen = vi.fn();
  renderHook(() => useStreamRecovery({ current: reopen }));
  show(false);
  vi.advanceTimersByTime(3000);
  show(true);
  expect(reopen).not.toHaveBeenCalled();
  show(false);
  vi.advanceTimersByTime(60_000);
  show(true);
  expect(reopen).toHaveBeenCalledOnce();
});
it('reopens when the browser restores a frozen page', () => {
  const reopen = vi.fn();
  renderHook(() => useStreamRecovery({ current: reopen }));
  const event = new Event('pageshow');
  Object.defineProperty(event, 'persisted', { value: true });
  window.dispatchEvent(event);
  expect(reopen).toHaveBeenCalledOnce();
});
