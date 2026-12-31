// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import {
  catalogEffects,
  livePorts,
  pluginBlock,
  pluginFor,
  plugins,
} from './plugin-model';
import { blockSummary } from './rig-model';
import { initialPreset, quick } from './session-model';
import { useRigHistory } from './use-rig-history';

it('maps each factory plugin to its own inputs on add, in the block and in All controls', () => {
  expect(new Set(plugins.map((p) => p.uri)).size).toBe(plugins.length);
  for (const p of plugins) {
    const model = catalogEffects.find((c) => c.id === p.uri)!.make('test');
    expect(pluginFor(model)).toBe(p);
    const ports = livePorts(p, model);
    expect(ports).toHaveLength(p.ports.length);
    for (const [i, port] of ports.entries()) {
      expect(port).toMatchObject({
        ...p.ports[i],
        value: port.default ?? port.min,
      });
      expect(port.value).toBeGreaterThanOrEqual(port.min);
      expect(port.value).toBeLessThanOrEqual(port.max);
    }
    const block = quick(model);
    expect(block.gear.pluginUri).toBe(p.uri);
    expect(block.ports!.length).toBeLessThanOrEqual(3);
    for (const c of block.ports!)
      expect(p.ports.find((port) => port.symbol === c.id)?.kind).toBe('range');
  }
});
it('keeps delay time, sync, modes and feedback distinct', () => {
  const p = plugins.find((p) => p.uri === 'urn:oxidal:plugin:echo#stereo')!;
  const model = pluginBlock(p, 'echo', { time: 425, mode: 1 });
  expect(quick(model).mode).toBe('Tape');
  expect(blockSummary(quick(model))).toBe('Delay · 425 ms');
  expect(livePorts(p, model)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        symbol: 'time',
        min: 20,
        max: 4000,
        unit: 'ms',
        value: 425,
      }),
      expect.objectContaining({ symbol: 'feedback', max: 110, unit: '%' }),
      expect.objectContaining({ symbol: 'mode', kind: 'choice' }),
      expect.objectContaining({ symbol: 'sync', kind: 'toggle' }),
    ]),
  );
});
it('keeps NAM processing on one supported block across scene changes, undo, compare and save', () => {
  const preset = initialPreset('show');
  const save = vi.fn();
  const versions = [{ name: 'Original', sound: preset.initial }];
  const { result } = renderHook(() =>
    useRigHistory(preset, false, versions, save),
  );
  const amp = (id = 'nam-A') => result.current.rig.find((b) => b.id === id)!;
  expect(amp().namSize).toBe(1);
  expect(amp('nam-B').namSize).toBeUndefined();
  act(() => result.current.controls(amp()).update({ namSize: 0 }));
  act(() => result.current.recall(preset.initial.scenes[2]!.id));
  expect(amp().namSize).toBe(0);
  act(() => result.current.undo());
  expect(amp().namSize).toBe(1);
  act(() => result.current.redo());
  act(() => result.current.setCompare(true));
  expect(amp().namSize).toBe(1);
  act(() => result.current.setCompare(false));
  expect(amp().namSize).toBe(0);
  act(() => result.current.commit());
  expect(save).toHaveBeenCalledWith([
    { name: 'Original', sound: result.current.sound },
  ]);
});

it('reads individual Fuzz and Wah controls from single-line declarations', () => {
  const ports = (name: string) =>
    plugins.find((p) => p.uri === 'urn:oxidal:plugin:' + name + '#stereo')!
      .ports;
  expect(ports('fuzz').map((p) => [p.name, p.unit])).toEqual([
    ['Drive', '%'],
    ['Tone', '%'],
    ['Mix', '%'],
    ['Level', 'dB'],
    ['Voice', undefined],
    ['Bias', '%'],
  ]);
  expect(ports('wah').map((p) => p.name)).toEqual([
    'Position',
    'Resonance',
    'Range',
    'Mix',
    'Movement',
    'Voice',
    'Depth',
    'Sensitivity',
    'Attack',
    'Release',
    'Rate',
    'Sync to tempo',
    'Tempo',
    'Division',
  ]);
});
