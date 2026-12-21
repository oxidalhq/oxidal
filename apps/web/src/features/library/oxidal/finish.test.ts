// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  calibration,
  changeEffectPack,
  effectPacks,
  installedLv2,
  libraryCatalog,
  presetDetails,
  publishRig,
} from '../../../api';
import { installPack, matchLevels } from './finish';

/** @see docs/factory-collection.md */
vi.mock('../../../api', () => ({
  calibration: vi.fn(async () => null),
  installedLv2: vi.fn(),
  libraryCatalog: vi.fn(),
  effectPacks: vi.fn(),
  changeEffectPack: vi.fn(),
  publishRig: vi.fn(),
  presetDetails: vi.fn(),
  rigLibrary: vi.fn(async () => ({
    native_profile: 'profile',
    presets: [],
    next: null,
  })),
  voiceCaptures: vi.fn(),
  nativeDefaults: vi.fn(async () => ({
    revision: 'd',
    settings: { nam_size: 1, multi_core: true, parameters: {} },
  })),
}));

const pack = (id: string, installed: boolean) => ({
  id,
  installed,
  name: id.toUpperCase(),
  package: id,
  qualification: 'q',
  size_mib: 5,
  usable_plugins: 3,
  website: 'https://example.invalid',
});
const packs = (installed: boolean, patch = {}) => ({
  audio_running: false,
  available: true,
  message: '',
  storage_writable: true,
  packs: ['guitarix', 'mda', 'dragonfly', 'calf', 'x42', 'invada'].map((id) =>
    pack(id, installed),
  ),
  ...patch,
});

beforeEach(() => {
  vi.mocked(libraryCatalog).mockResolvedValue({
    revision: 'c',
    starter_offered: false,
    items: [],
  } as never);
  vi.mocked(installedLv2).mockResolvedValue([]);
  vi.mocked(effectPacks).mockResolvedValue(packs(false) as never);
  vi.mocked(publishRig).mockResolvedValue({ revision: 'r' } as never);
  vi.mocked(presetDetails).mockResolvedValue({
    revision: 'p',
    entries: [],
  } as never);
});
afterEach(() => vi.clearAllMocks());

it('a pack that fails to install says why', async () => {
  vi.mocked(changeEffectPack).mockImplementation(
    async (id) =>
      ({
        ...packs(false, { message: 'No network.' }),
        packs: [pack(id, false)],
      }) as never,
  );
  await expect(installPack('guitarix')).rejects.toThrow('No network.');
});

const levels = (progress = {}) =>
  ({
    target_lufs: -20,
    entries: [],
    progress: {
      running: false,
      done: 0,
      total: 0,
      measured: 0,
      current: null,
      failed: [],
      error: null,
      ...progress,
    },
  }) as never;

it('measures newly saved sounds and waits for the run to end', async () => {
  vi.useFakeTimers();
  vi.mocked(calibration)
    .mockResolvedValueOnce(levels({ running: true }))
    .mockResolvedValueOnce(levels({ running: true }))
    .mockResolvedValueOnce(levels({ measured: 4 }));
  const done = matchLevels();
  await vi.advanceTimersByTimeAsync(1000);
  expect(await done).toBe('');
  expect(vi.mocked(calibration).mock.calls[0]?.[0]).toBe('run');
  vi.useRealTimers();
});

it('says why a level could not be matched, without failing', async () => {
  vi.mocked(calibration).mockResolvedValueOnce(
    levels({ error: 'Stop the effects preset before evening out' }),
  );
  expect(await matchLevels()).toBe(
    'Its level is not matched yet: Stop the effects preset before evening out. Use Even out in Levels.',
  );
  vi.mocked(calibration).mockRejectedValueOnce(new Error('offline'));
  expect(await matchLevels()).toContain('offline');
});
