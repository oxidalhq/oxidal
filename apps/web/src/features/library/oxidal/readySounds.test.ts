// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { afterEach, expect, it, vi } from 'vitest';

import {
  effectPacks,
  installedLv2,
  libraryCatalog,
  rigAudioState,
  voiceCaptures,
} from '../../../api';
import { unsavedReadySounds } from './readySounds';

vi.mock('../../../api', async (original) => ({
  ...(await original<typeof import('../../../api')>()),
  effectPacks: vi.fn(),
  installedLv2: vi.fn(),
  libraryCatalog: vi.fn(),
  rigAudioState: vi.fn(),
  voiceCaptures: vi.fn(),
}));

afterEach(() => vi.resetAllMocks());

it('still lists ready sounds when LV2 discovery is unavailable', async () => {
  vi.mocked(libraryCatalog).mockResolvedValue({
    revision: 'r',
    items: [],
  } as unknown as Awaited<ReturnType<typeof libraryCatalog>>);
  vi.mocked(installedLv2).mockRejectedValue(
    new Error('LV2 discovery is unavailable'),
  );
  vi.mocked(voiceCaptures).mockResolvedValue(null as never);
  vi.mocked(effectPacks).mockRejectedValue(new Error('offline'));
  vi.mocked(rigAudioState).mockRejectedValue(new Error('offline'));
  // Sounds that need LV2 wait; the call itself must not fail.
  await expect(unsavedReadySounds()).resolves.toBeInstanceOf(Array);
});
