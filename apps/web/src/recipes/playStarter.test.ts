// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { beforeEach, expect, it, vi } from 'vitest';

import {
  installedLv2,
  type Lv2Plugin,
  rigAudioCommand,
  rigAudioState,
  rigDocument,
  rigLibrary,
} from '../api';
import { buildFactoryRecipe } from '../factoryRecipes';
import { saveRecipe } from '../features/library/oxidal/finish';
import catalog from '../fixtures/factory-lv2.json';
import type { RigEntry } from '../generated/contract';
import { playStarter } from './playStarter';
import { starterPresets } from './starterPresets';

vi.mock('../api', () => ({
  playbackState: vi.fn(async () => ({
    device_owned: false,
    configured: { stream: { sample_rate: 48000 } },
  })),
  graphAudioState: vi.fn(async () => ({ device_owned: false })),
  installedLv2: vi.fn(async () => []),
  rigAudioCommand: vi.fn(),
  rigAudioState: vi.fn(async () => ({ phase: 'stopped' })),
  rigDocument: vi.fn(),
  rigLibrary: vi.fn(),
}));
vi.mock('../features/library/oxidal/finish', () => ({
  saveRecipe: vi.fn(async () => 'new'),
}));
const drive = starterPresets.find((recipe) => recipe.name === 'Drive Start')!;
const entry = (
  revision: string,
  origin: RigEntry['origin'] = 'oxidal_example',
): RigEntry => ({
  name: 'Oxidal · Drive Start',
  revision,
  origin,
  id: revision,
  topology: 'scenes',
  native_instances: 0,
  lv2_instances: 5,
});
const page = (presets: RigEntry[], next: string | null = null) => ({
  presets,
  next,
  native_profile: 'arm64',
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(rigDocument).mockImplementation(async (revision) => {
    const recipe = revision === 'old' ? { ...drive, id: 'ST-03' } : drive;
    const built = buildFactoryRecipe(
      recipe,
      catalog as Lv2Plugin[],
      {},
      'arm64',
    );
    return { revision, manifest: JSON.parse(built.manifest_json) };
  });
});

it('does not create a duplicate or stop audio if pagination repeats', async () => {
  vi.mocked(rigLibrary).mockResolvedValue(page([], 'loop'));
  await expect(playStarter(drive, null)).rejects.toThrow('preset library');
  expect(saveRecipe).not.toHaveBeenCalled();
});

it('preserves Mine and the old Drive Start, saving a corrected starter only once', async () => {
  const existing = [entry('personal', 'mine'), entry('old')];
  vi.mocked(rigLibrary)
    .mockResolvedValueOnce(page(existing))
    .mockResolvedValueOnce(page(existing, 'more'))
    .mockResolvedValueOnce(page([entry('new')]));
  await playStarter(drive, null);
  await playStarter(drive, null);
  expect(saveRecipe).toHaveBeenCalledTimes(1);
  expect(installedLv2).toHaveBeenCalledTimes(1);
  expect(rigDocument).not.toHaveBeenCalledWith('personal');
  expect(rigLibrary).toHaveBeenCalledWith('more');
  expect(
    vi.mocked(rigAudioCommand).mock.calls.map(([, command]) => command),
  ).toEqual([
    { kind: 'start', settings: expect.objectContaining({ revision: 'new' }) },
    { kind: 'start', settings: expect.objectContaining({ revision: 'new' }) },
  ]);
});

it('keeps the playing starter running when setup repeats', async () => {
  vi.mocked(rigLibrary).mockResolvedValueOnce(page([entry('new')], 'more'));
  vi.mocked(rigAudioState).mockResolvedValueOnce({
    phase: 'running',
    configured: { revision: 'new' },
  } as Awaited<ReturnType<typeof rigAudioState>>);
  await playStarter(drive, null);
  expect(rigLibrary).toHaveBeenCalledTimes(1);
  expect(saveRecipe).not.toHaveBeenCalled();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it.each([
  { phase: 'running', device_owned: true },
  { phase: 'stopped', configured: { prepared: [{ revision: 'keep' }] } },
  { phase: 'stopped', control: { modified: true } },
])(
  'protects an existing session before saving or starting a tone (%o)',
  async (state) => {
    vi.mocked(rigLibrary).mockResolvedValueOnce(page([]));
    vi.mocked(rigAudioState).mockResolvedValueOnce(
      state as unknown as Awaited<ReturnType<typeof rigAudioState>>,
    );
    await expect(playStarter(drive, null)).rejects.toThrow(/Rig/);
    expect(saveRecipe).not.toHaveBeenCalled();
    expect(rigAudioCommand).not.toHaveBeenCalled();
  },
);
