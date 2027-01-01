// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import type { RigAudioState } from '../../api';
import { requestScreen } from '../../screenNavigation';
import { usePhoneNotice } from './useAutoScene';
import { useBankControllers } from './useBankControllers';

vi.mock('./useBankControllers', () => ({ useBankControllers: vi.fn() }));
vi.mock('../../screenNavigation', () => ({ requestScreen: vi.fn() }));

const state = (connected: boolean) =>
  ({
    configured: { midi: { input: 'hw:1,0,0' } },
    control: { midi: { connected, events: 0 } },
  }) as unknown as RigAudioState;
const notice = (from: RigAudioState) =>
  renderHook(() => usePhoneNotice(from)).result.current;
const controller = (autoScene?: string, hint?: string) =>
  vi
    .mocked(useBankControllers)
    .mockReturnValue([{ source: 0, label: 'Pedal', autoScene, hint }] as never);

beforeEach(() => controller());

it('says which switch goes back to rigs', () => {
  controller('C again → Rigs', 'Press C again for rigs.');
  expect(notice(state(true))).toEqual({ text: 'Press C again for rigs' });
  controller('Rigs');
  expect(notice(state(true))).toEqual({ text: 'Footswitch picks rigs' });
  controller('Pick a scene');
  expect(notice(state(true))).toEqual({ text: 'Footswitch picks scenes' });
});

it('offers MIDI settings when the chosen controller is gone', () => {
  const lost = notice(state(false));
  expect(lost?.text).toBe('MIDI not connected');
  lost?.onFix?.();
  expect(requestScreen).toHaveBeenCalledWith({
    screen: 'settings',
    section: 'midi',
  });
});

it('stays empty without a controller or a hint', () => {
  expect(notice(state(true))).toBeUndefined();
  expect(notice({} as RigAudioState)).toBeUndefined();
});
