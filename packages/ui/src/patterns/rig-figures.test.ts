// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { BankProgress } from '../lib/bank-progress';
import {
  FAILED_BANK,
  PREPARING_BANK,
  READY_BANK,
  sampleBank,
  STARTING_BANK,
} from './bank-progress.fixtures';
import {
  arrangeFigures,
  matchFigure,
  rigContextFigures,
  rigFigures,
} from './rig-figures';

it('reads from level, to music, to health on each side', () => {
  const figures = (...labels: string[]) =>
    labels.map((label) => ({ label, value: '1' }));
  const { left, right } = arrangeFigures({
    left: figures(
      'Input',
      'DSP',
      'CPU',
      'Temp',
      'RAM',
      'Rig',
      'MIDI',
      'Source',
    ),
    right: figures('Output', 'Rig level', 'Buffer', 'Scenes', 'Xruns', 'Beat'),
  });
  expect(left.map((f) => f.label)).toEqual([
    'Input',
    'Rig',
    'Source',
    'MIDI',
    'CPU',
    'Temp',
    'RAM',
  ]);
  expect(right.map((f) => f.label)).toEqual([
    'Output',
    'Scenes',
    'Rig level',
    'Beat',
    'DSP',
    'Buffer',
    'Xruns',
  ]);
});
it('groups system and signal figures and shows normal memory use', () => {
  const { left, right } = rigFigures(-12, -8, {
    sceneName: 'Lead',
    offset: 1.5,
    readings: {
      dsp: { p95: 0.4, peak: 0.7 },
      cpu: 40,
      temperature: 52,
      ram: { used: 20, total: 100 },
      clips: 1,
      xruns: 3,
    },
  });
  expect(left.map((f) => f.label)).toEqual([
    'Input',
    'DSP',
    'CPU',
    'Temp',
    'RAM',
  ]);
  expect(right.map((f) => f.label)).toEqual([
    'Output',
    'Scene trim',
    'Clips',
    'Xruns',
  ]);
  expect(left.at(-1)?.attention).toBe(false);
});
it('distinguishes measured, corrected, unavailable and modified sounds', () => {
  const reading = { lufs: -19.5, offset_db: 0 };
  expect(matchFigure({ reading }).value).toBe('↑ +5.5 dB');
  expect(matchFigure({ reading: { ...reading, offset_db: -5.5 } }).value).toBe(
    'Matched',
  );
  expect(
    matchFigure({
      reading: { lufs: -23.5, offset_db: 0 },
      target: -23.5,
      factory: true,
    }).value,
  ).toBe('Reference');
  expect(
    matchFigure({ reading: { lufs: -41, offset_db: 12 }, factory: true }).value,
  ).toBe('Review');
  expect(matchFigure({ reading: { lufs: -29, offset_db: 0 } }).value).toBe(
    '↓ −4.0 dB',
  );
  expect(matchFigure({ factory: true }).value).toBe('Unmeasured');
  expect(matchFigure({ reading, modified: true }).value).toBe('Modified');
  expect(matchFigure({ reading, unavailable: true }).value).toBe('Unavailable');
  expect(matchFigure({ pending: true }).value).toBe('Pending');
});

it('keeps bank position separate from worker readiness and preset source', () => {
  const bank = ['a', 'b', 'c', 'd', 'e'];
  const prepared = [
    { revision: 'a' },
    { revision: 'c', error: 'Unavailable' },
    { revision: 'e' },
    { revision: 'outside' },
  ];
  const [slot, source] = rigContextFigures({
    revision: 'e',
    bank,
    prepared,
    source: 'Mine',
    native: true,
    lv2: true,
  });
  expect(slot?.value).toBe('5 of 5');
  expect(slot?.title).toContain('1 ready');
  expect(source?.value).toBe('Mine · Hybrid');
  expect(
    rigContextFigures({ bank, revision: 'other', prepared })[0]?.value,
  ).toBe('Outside · 5');
  expect(rigContextFigures({ bank: [] })[0]?.value).toBe('Empty');
  expect(
    rigContextFigures({ source: 'TONE3000', native: true }).map((f) => f.value),
  ).toEqual(['TONE3000']);
  expect(rigContextFigures({ source: 'Oxidal', lv2: true })[0]?.value).toBe(
    'Oxidal · LV2',
  );
});

it.each([
  [PREPARING_BANK, 'Preparing 8/33', 'loading', /Preparing Beefy Blues/],
  [STARTING_BANK, 'Preparing 33/33', 'loading', /Starting audio/],
  [sampleBank('preparing', 0, 1), 'Preparing', 'loading', /0 of 1/],
  [FAILED_BANK, 'Not loaded', 'warning', /Only the active preset is playing/],
])('says how the bank loads: %#', (loading, value, mark, title) => {
  const [slot, ...rest] = rigContextFigures({
    revision: 'rig-1',
    bank: ['rig-1', 'rig-2'],
    loading,
  });
  expect(rest).toEqual([]);
  expect(slot).toMatchObject({
    label: 'Gapless Bank',
    value,
    mark,
    stays: true,
  });
  expect(slot!.title).toMatch(title);
  expect(!!slot!.attention).toBe(mark === 'warning');
});

it('returns to the slot once the bank is loaded or a lone preset failed', () => {
  const value = (loading: BankProgress) =>
    rigContextFigures({ revision: 'b', bank: ['a', 'b'], loading })[0]?.value;
  expect(value(READY_BANK)).toBe('2 of 2');
  expect(value(sampleBank('idle', 0, 0))).toBe('2 of 2');
  expect(value(sampleBank('failed', 0, 1))).toBe('2 of 2');
});

it('shows the sounding scene independently of trim and keeps the full name in its hint', () => {
  const name = 'Brutal with a long delay and wide reverb';
  const figures = (position: number) =>
    rigFigures(null, null, {
      readings: {},
      activeScene: { position, total: 4, name },
    }).right;
  expect(figures(0)).toEqual([]);
  expect(figures(5)).toEqual([]);
  expect(figures(3)[0]?.value).toMatch(/^3 of 4 – Brutal.*…$/);
  expect(figures(3)[0]?.title).toContain(name);
});

it('keeps zero scenes above Auto Scene and leaves an unknown count blank', () => {
  const resource = {
    readings: {},
    autoScene: { value: 'Rigs', title: 'Pick a rig' },
  };
  const { right } = rigFigures(null, null, { ...resource, activeScene: 0 });
  expect(right.map(({ label, value }) => [label, value])).toEqual([
    ['Scenes', '0'],
    ['Auto Scene', 'Rigs'],
  ]);
  expect(
    rigFigures(null, null, resource).right.map((item) => item.label),
  ).toEqual(['Auto Scene']);
});
