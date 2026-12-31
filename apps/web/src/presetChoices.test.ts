// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  graphAudioState,
  keepReady,
  libraryCatalog,
  nativeState,
  playbackCommand,
  playbackState,
  presetDetails,
  presetLibrary,
  rigAudioCommand,
  rigAudioState,
  rigLibrary,
  voiceCaptures,
} from './api';
import {
  choiceKey,
  discardsSceneEdits,
  gaplessBank,
  loadPresetChoices,
  playSavedTone3000,
  playScenes,
  playTone3000,
  type PresetChoice,
  readyRevisions,
  rigTopologyLabel,
} from './presetChoices';
vi.mock('./api', () => ({
  graphAudioCommand: vi.fn(),
  keepReady: vi.fn(),
  graphAudioState: vi.fn(),
  nativeState: vi.fn(),
  presetDetails: vi.fn().mockResolvedValue({ revision: 'empty', entries: [] }),
  libraryCatalog: vi.fn().mockResolvedValue({ revision: 'empty', items: [] }),
  playbackCommand: vi.fn(),
  playbackState: vi.fn(),
  presetLibrary: vi.fn(),
  rigAudioCommand: vi.fn(),
  rigAudioState: vi.fn(),
  rigLibrary: vi.fn(),
  voiceCaptures: vi.fn(),
}));
beforeEach(() => {
  vi.mocked(keepReady).mockResolvedValue({ revisions: [] });
  vi.mocked(presetDetails).mockResolvedValue({
    revision: 'empty',
    entries: [],
  });
});
afterEach(() => {
  vi.resetAllMocks();
});
const a = 'a'.repeat(64);
const b = 'b'.repeat(64);
const scenes = (revision: string): PresetChoice => ({
  kind: 'scenes',
  revision,
  name: revision,
  scenes: [],
  topology: 'serial',
  nativeInstances: 1,
  lv2Instances: 2,
  origin: 'mine',
});

it('makes bounded adjacent live banks without inventing an engine lane limit', () => {
  const revisions = ['a', 'b', 'c', 'd', 'e'].map((letter) =>
    letter.repeat(64),
  );
  expect(gaplessBank(revisions[2]!, revisions)).toEqual(revisions.slice(0, 4));
  expect(gaplessBank(revisions[4]!, revisions)).toEqual(revisions.slice(4));
});

it('describes routing and actual processor counts without treating scenes as lanes', () => {
  expect(
    rigTopologyLabel({
      topology: 'serial',
      scenes: [],
      native_instances: 2,
      lv2_instances: 6,
    }),
  ).toBe('Serial chain · 2 NAM chains · 6 effects');
  expect(
    rigTopologyLabel({
      topology: 'parallel',
      scenes: [],
      native_instances: 2,
      lv2_instances: 1,
    }),
  ).toBe('Parallel paths · 2 NAM chains · 1 effect');
  expect(
    rigTopologyLabel({
      topology: 'scenes',
      scenes: ['Clean', 'Crunch', 'Heavy'],
      native_instances: 3,
      lv2_instances: 0,
    }),
  ).toBe('3 scenes · 3 NAM chains');
  expect(
    rigTopologyLabel({
      topology: 'serial',
      scenes: [],
      native_instances: 1,
      lv2_instances: 0,
    }),
  ).toBe('NAM chain');
});

it('asks before another scenes preset replaces unsaved edits, unless it is kept ready', () => {
  const playing = { revision: a, modified: true, ready: [] as string[] };
  expect(discardsSceneEdits(scenes(b), playing)).toBe(true);
  expect(discardsSceneEdits(scenes(a), playing)).toBe(false);
  expect(discardsSceneEdits(scenes(b), { ...playing, ready: [b] })).toBe(false);
  expect(discardsSceneEdits(scenes(b), { ...playing, modified: false })).toBe(
    false,
  );
  expect(
    discardsSceneEdits(
      {
        kind: 'tone3000',
        id: 'x',
        owned: false,
        name: 'x',
        origin: 'tone3000',
      },
      playing,
    ),
  ).toBe(false);
});

it('keeps live edits when a prepared preset fails before the switch', async () => {
  const failed = {
    phase: 'running',
    device_owned: true,
    configured: { revision: a, stream: {} },
    control: {
      modified: true,
      prepared: [{ revision: b, error: 'Load failed' }],
    },
  };
  expect(
    discardsSceneEdits(scenes(b), {
      revision: a,
      modified: true,
      ready: readyRevisions(failed),
    }),
  ).toBe(true);

  vi.mocked(rigAudioState).mockResolvedValue(failed as never);
  const review = vi.fn();
  await playScenes(b, [], review);
  expect(review).toHaveBeenCalledOnce();
  expect(rigAudioCommand).not.toHaveBeenCalled();
  expect(playbackState).not.toHaveBeenCalled();
});

it('resumes the last scenes preset with its edits instead of starting it fresh', async () => {
  const stopped = {
    phase: 'stopped',
    device_owned: false,
    configured: { revision: a, stream: {} },
  };
  vi.mocked(rigAudioState).mockResolvedValue(stopped as never);
  vi.mocked(playbackState).mockResolvedValue({ device_owned: false } as never);
  vi.mocked(graphAudioState).mockResolvedValue({
    device_owned: false,
  } as never);
  await playScenes(a);
  expect(rigAudioCommand).toHaveBeenCalledTimes(1);
  expect(vi.mocked(rigAudioCommand).mock.calls[0]![1]).toEqual({
    kind: 'restart',
  });
  await playScenes(b);
  expect(vi.mocked(rigAudioCommand).mock.calls[1]![1]).toMatchObject({
    kind: 'start',
    settings: { revision: b, recall: null },
  });
});

it('starts an adjacent live bank so later preset choices use the resident switch', async () => {
  const stopped = {
    phase: 'stopped',
    device_owned: false,
    configured: { revision: 'c'.repeat(64), stream: {} },
  };
  vi.mocked(rigAudioState).mockResolvedValue(stopped as never);
  vi.mocked(playbackState).mockResolvedValue({ device_owned: false } as never);
  vi.mocked(graphAudioState).mockResolvedValue({
    device_owned: false,
  } as never);
  await playScenes(a, [a, b]);
  expect(vi.mocked(rigAudioCommand).mock.calls.at(-1)?.[1]).toMatchObject({
    kind: 'start',
    settings: {
      revision: a,
      prepared: [{ revision: b, recall: null }],
    },
  });
});

it('switches inside the loaded live bank without releasing the interface', async () => {
  vi.mocked(rigAudioState).mockResolvedValue({
    phase: 'running',
    configured: {
      revision: a,
      stream: { input: { sample_rate: 48_000 } },
    },
    control: {
      session: 'resident',
      revision: 7,
      prepared: [{ revision: b, error: null }],
    },
  } as never);
  await playScenes(b, [a, b]);
  expect(rigAudioCommand).toHaveBeenCalledWith(expect.anything(), {
    kind: 'switch',
    command: {
      session: 'resident',
      expected_revision: 7,
      revision: b,
      fade_frames: 480,
    },
  });
  expect(playbackState).not.toHaveBeenCalled();
  expect(graphAudioState).not.toHaveBeenCalled();
});

it('uses catalog order and hides archived and superseded source rows', async () => {
  vi.mocked(presetLibrary).mockResolvedValue([
    { sha256: 'a', name: 'Original A' },
    { sha256: 'b', name: 'Original B' },
    { sha256: 'c', name: 'Old revision' },
  ] as never);
  vi.mocked(nativeState).mockResolvedValue({
    owned: [{ id: 'a', preset: { name: 'Copy' } }],
  } as never);
  vi.mocked(rigLibrary).mockResolvedValue({
    presets: [
      {
        revision: 'r',
        name: 'Scenes',
        scenes: ['Clean', 'Heavy'],
        topology: 'scenes',
        native_instances: 2,
        lv2_instances: 0,
      },
    ],
  } as never);
  const item = (
    kind: 'original' | 'owned' | 'rig',
    id: string,
    name: string,
    archived = false,
  ) => ({ kind, id, name, source_name: name, archived });
  vi.mocked(libraryCatalog).mockResolvedValue({
    revision: 'confirmed',
    items: [
      item('original', 'b', 'First'),
      item('rig', 'r', 'Scenes'),
      item('owned', 'a', 'Copy'),
      item('original', 'a', 'Original A', true),
      { ...item('original', 'c', 'Old revision'), superseded: true },
    ],
  });
  const result = await loadPresetChoices();
  expect(result.items.map(choiceKey)).toEqual([
    'original:b',
    'scenes:r',
    'copy:a',
  ]);
  expect(result.items[0]?.name).toBe('First');
  expect(result.error).toBe('');
});

it('keeps downloaded capture assets out of preset choices but keeps saved copies', async () => {
  vi.mocked(presetLibrary).mockResolvedValue([]);
  vi.mocked(nativeState).mockResolvedValue({
    owned: [
      { id: 'capture', preset: { name: 'Amp capture' } },
      { id: 'saved', preset: { name: 'My preset' } },
    ],
  } as never);
  vi.mocked(rigLibrary).mockResolvedValue({ presets: [], next: null } as never);
  vi.mocked(libraryCatalog).mockResolvedValue({ revision: 'r', items: [] });
  vi.mocked(voiceCaptures).mockResolvedValue({
    captures: [{ source: { source: { kind: 'owned', preset: 'capture' } } }],
    downloaded: [],
  } as never);
  expect((await loadPresetChoices()).items.map(choiceKey)).toEqual([
    'copy:saved',
  ]);
});

it('reads every page of saved rigs, so the picker lists the whole set list', async () => {
  const entry = (revision: string, name: string) => ({
    revision,
    id: name,
    name,
    origin: 'oxidal_example' as const,
    native_instances: 0,
    lv2_instances: 1,
    topology: 'serial' as const,
    scenes: [],
  });
  vi.mocked(presetLibrary).mockResolvedValue([]);
  vi.mocked(nativeState).mockResolvedValue({ owned: [] } as never);
  vi.mocked(rigLibrary).mockImplementation(async (after) =>
    after === 'first-last'
      ? { presets: [entry(b, 'Second page')], next: null, native_profile: 'p' }
      : {
          presets: [entry(a, 'First page')],
          next: 'first-last',
          native_profile: 'p',
        },
  );
  vi.mocked(libraryCatalog).mockResolvedValue({
    revision: 'r',
    items: [a, b].map((id, i) => ({
      kind: 'rig',
      id,
      name: `Sound ${i}`,
      source_name: `Sound ${i}`,
      archived: false,
      origin: 'oxidal_example',
      in_set_list: true,
    })),
  } as never);
  const { items } = await loadPresetChoices();
  expect(items.map((item) => item.name)).toEqual(['Sound 0', 'Sound 1']);
  expect(items.every((item) => item.inSetList)).toBe(true);
  expect(vi.mocked(rigLibrary)).toHaveBeenCalledWith('first-last');
});

it('starts the previous scenes preset again when a TONE3000 preset cannot start', async () => {
  const playing = { device_owned: true, phase: 'running' };
  const stopped = { device_owned: false, phase: 'stopped' };
  // Running before the switch, then stopped once the interface is freed.
  vi.mocked(rigAudioState)
    .mockResolvedValueOnce(playing as never)
    .mockResolvedValue(stopped as never);
  vi.mocked(graphAudioState).mockResolvedValue(stopped as never);
  vi.mocked(playbackState).mockResolvedValue({ device_owned: false } as never);
  vi.mocked(rigAudioCommand).mockResolvedValue(stopped as never);
  vi.mocked(playbackCommand).mockRejectedValue(
    new Error('A block could not load.'),
  );
  await expect(playTone3000('preset', false)).rejects.toThrow(
    'A block could not load. The previous sound is playing again.',
  );
  expect(rigAudioCommand).toHaveBeenNthCalledWith(1, playing, { kind: 'stop' });
  expect(rigAudioCommand).toHaveBeenLastCalledWith(stopped, {
    kind: 'restart',
  });
});

it('starts an unprepared Library preset alone and still plans the entire group for a bank member', async () => {
  const revisions = Array.from({ length: 32 }, (_, i) =>
    i.toString(16).padStart(64, '0'),
  );
  const playing = revisions[10]!;
  const config = {
    revision: playing,
    active_position: 10,
    prepared: revisions
      .filter((x) => x !== playing)
      .map((revision) => ({ revision, recall: null })),
    stream: {},
  };
  vi.mocked(rigAudioState).mockResolvedValue({
    phase: 'stopped',
    configured: config,
  } as never);
  vi.mocked(playbackState).mockResolvedValue({ device_owned: false } as never);
  vi.mocked(graphAudioState).mockResolvedValue({
    device_owned: false,
  } as never);
  vi.mocked(keepReady).mockRejectedValueOnce(new Error('unreachable'));
  await expect(playScenes(a)).rejects.toThrow('unreachable');
  expect(playbackState).not.toHaveBeenCalled();
  vi.mocked(keepReady).mockResolvedValue({ revisions });
  await playScenes(a);
  expect(rigAudioCommand).toHaveBeenCalledWith(expect.anything(), {
    kind: 'start',
    settings: {
      revision: a,
      stream: {},
      recall: null,
      prepared: [],
    },
  });
  const member = revisions[5]!;
  await playScenes(member);
  expect(vi.mocked(rigAudioCommand).mock.calls.at(-1)?.[1]).toEqual({
    kind: 'start',
    settings: {
      revision: member,
      active_position: 5,
      stream: {},
      recall: null,
      prepared: revisions
        .filter((revision) => revision !== member)
        .map((revision) => ({ revision, recall: null })),
    },
  });
});

it('loads the whole bank again after a preset from outside it', async () => {
  const revisions = Array.from({ length: 12 }, (_, i) =>
    i.toString(16).padStart(64, '0'),
  );
  vi.mocked(rigAudioState).mockResolvedValue({
    phase: 'stopped',
    configured: { revision: a, prepared: [], stream: {} },
  } as never);
  vi.mocked(playbackState).mockResolvedValue({ device_owned: false } as never);
  vi.mocked(graphAudioState).mockResolvedValue({
    device_owned: false,
  } as never);
  vi.mocked(keepReady).mockResolvedValue({ revisions });
  await playScenes(revisions[7]!);
  expect(vi.mocked(rigAudioCommand).mock.calls.at(-1)?.[1]).toMatchObject({
    kind: 'start',
    settings: {
      revision: revisions[7],
      active_position: 7,
      prepared: revisions
        .filter((_, i) => i !== 7)
        .map((revision) => ({ revision, recall: null })),
    },
  });
});

it('protects edited alternatives before starting a sound outside the bank', async () => {
  vi.mocked(keepReady).mockResolvedValue({ revisions: [a] });
  vi.mocked(rigAudioState).mockResolvedValue({
    phase: 'running',
    device_owned: true,
    configured: { revision: 'c'.repeat(64), stream: {} },
    control: { prepared: [{ revision: a, modified: true }] },
  } as never);
  await expect(playScenes(b)).rejects.toThrow('Save edits');
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('preset load latency uses the confirmed Stop revision for a cold start', async () => {
  vi.useFakeTimers();
  try {
    const began = Date.now();
    const delay = () => new Promise((resolve) => setTimeout(resolve, 40));
    const opening = {
      session: 'device',
      revision: 7,
      phase: 'running',
      device_owned: true,
      configured: { revision: a, stream: {} },
      control: { session: 'worker', revision: 3, prepared: [] },
    };
    const stopped = {
      ...opening,
      phase: 'stopped',
      revision: 9,
      device_owned: false,
    };
    let state = opening;
    let started: number | undefined;
    vi.mocked(rigAudioState).mockImplementation(async () => {
      await delay();
      return state as never;
    });
    vi.mocked(keepReady).mockImplementation(async () => {
      await delay();
      return { revisions: [a] } as never;
    });
    const other = async () => {
      await delay();
      return { device_owned: false } as never;
    };
    vi.mocked(playbackState).mockImplementation(other);
    vi.mocked(graphAudioState).mockImplementation(other);
    vi.mocked(rigAudioCommand).mockImplementation(async (_, action) => {
      if (action.kind === 'start') started = Date.now() - began;
      await delay();
      if (action.kind === 'stop') state = stopped;
      return state as never;
    });
    const pending = playScenes(b);
    await vi.advanceTimersByTimeAsync(500);
    await pending;
    expect(rigAudioCommand).toHaveBeenNthCalledWith(1, opening, {
      kind: 'stop',
    });
    expect(rigAudioCommand).toHaveBeenNthCalledWith(
      2,
      stopped,
      expect.objectContaining({
        kind: 'start',
        settings: expect.objectContaining({ revision: b, prepared: [] }),
      }),
    );
    expect(started).toBe(120);
    expect(playbackState).not.toHaveBeenCalled();
    expect(graphAudioState).not.toHaveBeenCalled();
    expect(rigAudioState).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it('preset load latency starts the saved native sound with the post-stop revision', async () => {
  const running = {
    session: 'device',
    revision: 4,
    device_owned: true,
    configured: { stream: {} },
  };
  const stopped = { ...running, revision: 6, device_owned: false };
  vi.mocked(playbackState).mockResolvedValue(running as never);
  vi.mocked(rigAudioState).mockResolvedValue({ device_owned: false } as never);
  vi.mocked(graphAudioState).mockResolvedValue({
    device_owned: false,
  } as never);
  vi.mocked(playbackCommand).mockResolvedValue(stopped as never);
  await playSavedTone3000('saved', true);
  expect(playbackCommand).toHaveBeenNthCalledWith(1, running, { kind: 'stop' });
  expect(playbackCommand).toHaveBeenNthCalledWith(
    2,
    stopped,
    expect.objectContaining({ kind: 'start' }),
  );
  expect(playbackState).toHaveBeenCalledOnce();
});

it('preset load latency waits for a pending release and respects a conflicting start', async () => {
  vi.useFakeTimers();
  try {
    const opening = {
      session: 'device',
      revision: 7,
      phase: 'running',
      device_owned: true,
      configured: { revision: a, stream: {} },
      control: { prepared: [] },
    };
    const pending = { ...opening, phase: 'stopping', revision: 8 };
    const stopped = {
      ...pending,
      phase: 'stopped',
      revision: 9,
      device_owned: false,
    };
    vi.mocked(rigAudioState)
      .mockResolvedValueOnce(opening as never)
      .mockResolvedValue(stopped as never);
    vi.mocked(playbackState).mockResolvedValue({
      device_owned: false,
    } as never);
    vi.mocked(graphAudioState).mockResolvedValue({
      device_owned: false,
    } as never);
    vi.mocked(rigAudioCommand)
      .mockResolvedValueOnce(pending as never)
      .mockRejectedValueOnce(new Error('conflicting revision'));
    const failed = expect(playScenes(b)).rejects.toThrow(
      'conflicting revision',
    );
    await vi.advanceTimersByTimeAsync(149);
    expect(rigAudioCommand).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    expect(rigAudioCommand).toHaveBeenCalledTimes(2);
    expect(rigAudioCommand).toHaveBeenLastCalledWith(
      stopped,
      expect.objectContaining({ kind: 'start' }),
    );
  } finally {
    vi.useRealTimers();
  }
});
