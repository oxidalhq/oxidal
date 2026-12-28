// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { installedLv2, type Lv2Plugin } from '../../api';
import { useLv2Catalog } from './useLv2Controls';
import type { RigViewProps } from './useMixedRigSession';

vi.mock('../../api', async (actual) => ({
  ...(await actual<typeof import('../../api')>()),
  installedLv2: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const list = [{ uri: 'urn:echo' }] as Lv2Plugin[];
const at = (session: string | null, connected = true, uri = 'urn:echo') =>
  ({
    rig: {
      connected,
      matching: {
        manifest: { oxidal: { lv2: [{ pluginUri: uri }] } },
      },
    },
    vm: { state: { control: session ? { session } : null } },
  }) as unknown as RigViewProps;

it('is undefined until the list arrives, then reads it again after an audio restart', async () => {
  vi.mocked(installedLv2).mockResolvedValueOnce(list);
  const { result, rerender } = renderHook(useLv2Catalog, {
    initialProps: at('one'),
  });
  expect(result.current).toBeUndefined();
  await waitFor(() => expect(result.current).toBe(list));

  let answer: (plugins: Lv2Plugin[]) => void = () => {};
  vi.mocked(installedLv2).mockReturnValueOnce(
    new Promise((resolve) => (answer = resolve)),
  );
  rerender(at(null));
  rerender(at('two'));
  await waitFor(() => expect(installedLv2).toHaveBeenCalledTimes(2));
  expect(result.current).toBe(list);
  const next = [...list];
  await act(async () => answer(next));
  expect(result.current).toBe(next);
});

it('is not read again for another preset, unless that uses an effect installed since', async () => {
  vi.mocked(installedLv2).mockResolvedValue(list);
  const { result, rerender } = renderHook(useLv2Catalog, {
    initialProps: at('one'),
  });
  await waitFor(() => expect(result.current).toBe(list));
  await act(async () => rerender(at('two')));
  expect(installedLv2).toHaveBeenCalledTimes(1);
  await act(async () => rerender(at('three', true, 'urn:new')));
  expect(installedLv2).toHaveBeenCalledTimes(2);
});

it('stops waiting when the list cannot be read, or the device is away', async () => {
  vi.mocked(installedLv2).mockRejectedValue(new Error('no list'));
  const { result, rerender } = renderHook(useLv2Catalog, {
    initialProps: at('one'),
  });
  await waitFor(() => expect(result.current).toEqual([]));
  rerender(at('one', false));
  expect(result.current).toEqual([]);
});
