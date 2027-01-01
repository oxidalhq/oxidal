// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { readingSummary } from '@oxidal/design-system/lib/block-readings';
import type { PluginControl } from '@oxidal/design-system/patterns/plugin-panel';

import { effectControls, effectKnobs, effectReadings } from './useLv2Controls';

const port = (symbol: string, value: number): PluginControl => ({
  symbol,
  kind: 'range',
  value,
  min: 0,
  max: 100,
});
const mix = (value: number, node = 'delay') => ({
  node,
  symbol: 'dry_wet',
  value,
});
const scenes = [
  { id: 'clean', controls: [mix(12)] },
  { id: 'lead', controls: [mix(67)] },
];
const controls = (wet: number) => {
  const main = [
    { ...port('time', 32), name: 'Delay time', unit: 'ms' },
    port('feedback', 0.45),
  ];
  return {
    ...effectControls([], undefined, 'delay', []),
    main,
    controls: [...main, { ...port('dry_wet', wet), unit: '%' }],
  };
};

it('promotes changing controls and shows the live value through edits and recalls', () => {
  for (const wet of [12, 67, 45, 12]) {
    const readings = effectReadings('delay', controls(wet), scenes);
    expect(readings).toEqual([
      {
        symbol: 'dry_wet',
        label: 'Dry wet',
        value: wet + '.0 %',
        varies: true,
      },
      { symbol: 'time', label: 'Delay time', value: '32.0 ms', varies: false },
    ]);
    expect(readingSummary(readings)).toBe(
      'Dry wet ' + wet + '.0 % (varies by scene) · Delay time 32.0 ms',
    );
  }
});

it('keeps main settings for shared values and ignores another pedal with the same symbols', () => {
  const settings = scenes.map((s, i) => ({
    ...s,
    controls: [mix(12), mix(i, 'reverb')],
  }));
  expect(
    effectReadings('delay', controls(12), settings).map((r) => [
      r.label,
      r.varies,
    ]),
  ).toEqual([
    ['Delay time', false],
    ['Feedback', false],
  ]);
});

it('uses the saved pedal value for missing snapshots and honours draft overrides', () => {
  const saved = { dry_wet: 12 };
  const sparse = [{ id: 'clean' }, { id: 'lead', controls: [mix(12)] }];
  const readings = effectReadings('delay', controls(18), sparse, saved, {
    lead: [mix(18)],
  });
  expect(readings[0]).toMatchObject({ symbol: 'dry_wet', varies: true });
  const reverted = effectReadings('delay', controls(12), scenes, saved, {
    lead: [mix(12)],
  });
  expect(reverted.every((r) => !r.varies)).toBe(true);
});

it('marks a stepped scene control and uses its named choice', () => {
  const effect = controls(12);
  effect.controls.push({
    ...port('mode', 1),
    kind: 'choice',
    choices: [{ value: 1, label: 'Tape' }],
  });
  const settings = scenes.map((s, i) => ({
    ...s,
    controls: [{ node: 'delay', symbol: 'mode', value: i }],
  }));
  expect(effectReadings('delay', effect, settings)[0]).toEqual({
    symbol: 'mode',
    label: 'Mode',
    value: 'Tape',
    varies: true,
  });
  expect(effectReadings('delay', effect, []).map((r) => r.symbol)).toEqual([
    'time',
    'feedback',
  ]);
});

it('matches the changing setting to the active scene colour only', () => {
  for (const colour of ['var(--scene-1)', 'var(--scene-2)']) {
    const readings = effectReadings(
      'delay',
      controls(20),
      scenes,
      {},
      undefined,
      colour,
    );
    expect(readings.map((r) => r.sceneColour)).toEqual([colour, undefined]);
  }
});

it('turns each knob to its control and says Off as the panel does', () => {
  const tone = { ...port('tonality', 100), offAt: 100, unit: 'Hz' };
  const main = [port('time', 25), tone];
  const effect = { ...controls(0), main, controls: main };
  expect(effectKnobs(effect).map(({ value, at }) => ({ value, at }))).toEqual([
    { value: '25.0', at: 0.25 },
    { value: 'Off', at: 1 },
  ]);
  expect(effectReadings('delay', effect, [])[1]!.value).toBe('Off');
});

it('puts the gain of each EQ band on the knobs, not the frequencies', () => {
  const gains = ['low', 'low_mid', 'high_mid', 'high'];
  const symbols = gains.flatMap((gain) => [gain, gain + '_freq']);
  const effect = effectControls(
    [],
    'urn:oxidal:plugin:eq#stereo',
    'eq',
    symbols.map((symbol) => ({
      target: { kind: 'lv2', node: 'eq', symbol },
      label: symbol,
      value: 0,
      minimum: -15,
      maximum: 15,
      integer: false,
      toggle: false,
    })) as unknown as Parameters<typeof effectControls>[3],
  );
  expect(effectKnobs(effect).map(({ symbol, at }) => [symbol, at])).toEqual(
    gains.map((gain) => [gain, 0.5]),
  );
});
