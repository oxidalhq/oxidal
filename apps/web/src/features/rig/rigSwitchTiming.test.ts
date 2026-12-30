// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { act, renderHook, waitFor } from '@testing-library/react';
import { performance as clock, type PerformanceMark } from 'node:perf_hooks';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { rigAudioCommand, type RigAudioState, rigAudioState } from '../../api';
import { DeviceError } from '../../lib/friendlyError';
import type { PresetChoice } from '../../presetChoices';
import { RigSwitchTiming } from './rigSwitchTiming';
import { useMixedRigSession } from './useMixedRigSession';

vi.mock('../../api', () => ({
  rigAudioCommand: vi.fn(),
  rigAudioState: vi.fn(),
  rigDocument: async (revision: string) => ({
    revision,
    manifest: {
      name: revision,
      extensions: {},
      resources: [],
      tone3000: { instances: [] },
    },
  }),
  sceneDraft: async () => null,
  libraryCatalog: async () => ({ items: [] }),
}));

const entry = 'oxidal.rig.switch';
const events = () =>
  clock
    .getEntriesByName(entry, 'mark')
    .map((mark) => (mark as PerformanceMark).detail);
const steps = () => events().map((event) => event.step);
function rig(revision: string, session = 'worker-' + revision) {
  return {
    phase: 'running',
    session: 'server',
    revision: 1,
    device_owned: true,
    configured: {
      revision,
      stream: {
        input: { sample_rate: 48000 },
        output: { sample_rate: 48000, period_frames: 128 },
      },
    },
    control: {
      session,
      controls: [],
      revision: 1,
      source_revision: revision,
      scene: 'intro',
      prepared: [{ revision: 'B', name: 'Private title', modified: false }],
    },
  } as unknown as RigAudioState;
}

beforeEach(() => {
  vi.stubGlobal('performance', clock);
});
afterEach(() => {
  clock.clearMarks(entry);
  vi.unstubAllGlobals();
});

it('separates a cached document from confirmed playback and the committed model', () => {
  const timing = new RigSwitchTiming();
  const first = rig('A');
  const next = rig('B');
  timing.document('B', true);
  timing.start(first, 'B', 'picker');
  const preparing = { ...next, control: first.control };
  timing.accept(first, preparing);
  timing.committed('B', 'worker-A');
  expect(steps()).toEqual(['requested', 'document-ready']);
  timing.accept(preparing, next);
  timing.accept(next, next);
  timing.committed('B', 'worker-A');
  timing.committed('B', 'worker-B');
  timing.committed('B', 'worker-B');
  expect(steps()).toEqual([
    'requested',
    'document-ready',
    'worker-confirmed',
    'graph-committed',
  ]);
  expect(events()[0]).toMatchObject({
    source: 'A',
    target: 'B',
    origin: 'picker',
    cached: true,
    prepared: true,
    scene: 'intro',
    sampleRate: 48000,
    bufferFrames: 128,
  });
  expect(events().at(-1).elapsedMs).toBeGreaterThanOrEqual(
    events()[0].elapsedMs,
  );
  expect(JSON.stringify(events())).not.toMatch(
    /worker-A|worker-B|Private title/,
  );
});

it('ignores the late graph after an external recall and records a document retry', () => {
  const timing = new RigSwitchTiming();
  const first = rig('A');
  const next = rig('B');
  const last = rig('C');
  timing.accept(null, first);
  timing.accept(first, first);
  timing.accept(first, next);
  timing.accept(next, last);
  timing.document('B', true);
  timing.committed('B', 'worker-B');
  timing.document('C', false);
  timing.document('C', true);
  timing.committed('C', 'worker-C');
  expect(steps()).toEqual([
    'observed',
    'worker-confirmed',
    'superseded',
    'observed',
    'worker-confirmed',
    'document-failed',
    'document-ready',
    'graph-committed',
  ]);
  expect(events().at(-1)).toMatchObject({
    source: 'B',
    target: 'C',
    origin: 'observed',
    cached: false,
    prepared: false,
  });
});

it('counts lost replies separately from a worker failure and never confirms a failed switch', () => {
  const timing = new RigSwitchTiming();
  const first = rig('A');
  const next = rig('B');
  timing.start(first, 'B', 'prepared');
  timing.failed('request-failed');
  timing.failed('readback-failed');
  timing.accept(first, { ...next, phase: 'failed' });
  timing.document('B', true);
  timing.committed('B', 'worker-B');
  expect(steps()).toEqual([
    'requested',
    'request-failed',
    'readback-failed',
    'failed',
  ]);
});

it('tolerates unavailable performance APIs', () => {
  const timing = new RigSwitchTiming();
  vi.stubGlobal('performance', { now: () => 0 });
  timing.start(rig('A'), 'B', 'picker');
  timing.accept(rig('A'), rig('B'));
  timing.document('B', true);
  timing.committed('B', 'worker-B');
  expect(steps()).toEqual([]);
});

it('waits for dirty edit review and never retries a protected prepared switch', async () => {
  const first = rig('A');
  first.control!.modified = true;
  vi.mocked(rigAudioState).mockResolvedValue(first);
  vi.mocked(rigAudioCommand).mockRejectedValue(
    new DeviceError('Protect is on.', 'locked', 423),
  );
  const props = {
    connected: true,
    otherPlaying: false,
    onPlaying: vi.fn(),
    onPresent: vi.fn(),
  };
  const { result, unmount } = renderHook(() => useMixedRigSession(props));
  const choice: PresetChoice = {
    kind: 'scenes',
    revision: 'C',
    name: 'Cold',
    origin: 'mine',
    topology: 'serial',
    scenes: [],
    nativeInstances: 1,
    lv2Instances: 1,
  };
  try {
    await waitFor(() => expect(result.current.matching?.revision).toBe('A'));
    await act(async () => result.current.choose(choice));
    expect(result.current.discarding).toMatchObject({ revision: 'C' });
    expect(steps()).toEqual([]);
    expect(rigAudioCommand).not.toHaveBeenCalled();
    await act(async () => result.current.setDiscarding(null));
    await act(async () => result.current.choose({ ...choice, revision: 'B' }));
    expect(rigAudioCommand).toHaveBeenCalledTimes(1);
    expect(rigAudioCommand).toHaveBeenCalledWith(
      first,
      expect.objectContaining({ kind: 'switch' }),
    );
    expect(result.current.error).toContain('Protect is on');
    expect(result.current.matching?.revision).toBe('A');
    expect(result.current.view?.changed).toBe(true);
    expect(steps()).toContain('request-failed');
    expect(steps()).not.toContain('worker-confirmed');
  } finally {
    unmount();
  }
});

it('opens a preset outside the bank without a question when only the scene changed', async () => {
  const first = rig('A');
  first.control!.modified = true;
  first.control!.matches_saved_scene = true;
  vi.mocked(rigAudioState).mockResolvedValue(first);
  vi.mocked(rigAudioCommand).mockClear();
  vi.mocked(rigAudioCommand).mockResolvedValue(rig('B'));
  const { result, unmount } = renderHook(() =>
    useMixedRigSession({
      connected: true,
      otherPlaying: false,
      onPlaying: vi.fn(),
      onPresent: vi.fn(),
    }),
  );
  try {
    await waitFor(() => expect(result.current.matching?.revision).toBe('A'));
    await act(async () =>
      result.current.choose({
        kind: 'scenes',
        revision: 'C',
        name: 'Cold',
        origin: 'mine',
        topology: 'serial',
        scenes: [],
        nativeInstances: 1,
        lv2Instances: 1,
      }),
    );
    expect(result.current.discarding).toBeNull();
  } finally {
    unmount();
  }
});
