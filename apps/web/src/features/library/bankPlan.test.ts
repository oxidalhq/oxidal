// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { SetOrder } from '../../api';
import { nextRigs, planBank } from './bankPlan';
const rigs = Array.from({ length: 24 }, (_, i) => ({
  revision: String(i),
  native_instances: 1,
  lv2_instances: 0,
}));
const bank = rigs.map(({ revision }) => ({
  revision,
  id: revision,
  pinned: revision === '10',
}));
it('keeps all members and admits more or fewer than four alternatives by rehearsal budget', () => {
  const run = (frames: number) =>
    planBank(bank, '0', rigs, { guide: { frames, rate: 48000 } });
  expect(run(256).plan).toEqual(['10', '1', '2', '3', '4', '5']);
  expect(run(96).plan).toEqual(['10', '1']);
  expect(run(512).plan).toEqual([]);
  expect(run(512).estimateBlock).toBe('unsupported');
  expect(run(96).estimateBlock).toBeUndefined();
  expect(planBank(bank, '0', rigs, {}).plan).toEqual(['10', '1', '2', '3']);
  expect(bank).toHaveLength(24);
});
it('only suggests changing the estimate for available candidates', () => {
  const options = { guide: { frames: 96, rate: 48000 } };
  expect(planBank(bank, 'missing', rigs, options).estimateBlock).toBe(
    'unknown',
  );
  expect(
    planBank(bank, '0', rigs.slice(0, 1), options).estimateBlock,
  ).toBeUndefined();
});
it('respects deliberate jumps, pins and repeated songs without duplicating the playing graph', () => {
  const order = {
    revision: 'now',
    entries: Array.from({ length: 50 }, (_, i) => ({
      content: String(i % 8),
      name: 'song',
      entry: {
        id: String(i),
        preset: { kind: 'rig', id: String(i % 8) },
        settings: {},
      },
    })),
  } as SetOrder;
  expect(
    planBank(bank, '0', rigs, { upcoming: nextRigs(order, '40') }).plan,
  ).toEqual(['10', '1', '2', '3']);
  expect(
    planBank(bank, '6', rigs, { upcoming: nextRigs(order, '6') }).plan,
  ).toEqual(['10', '7', '0', '1']);
  expect(() => nextRigs(order, 'deleted')).toThrow(/changed/);
});
it('keeps missing and expensive rigs waiting without displacing smaller candidates', () => {
  const result = planBank(
    bank,
    '0',
    rigs
      .slice(0, 10)
      .map((r) => (r.revision === '1' ? { ...r, lv2_instances: 20 } : r)),
    { guide: { frames: 96, rate: 48000 } },
  );
  expect(result.plan).toEqual(['2', '3']);
  expect(result.skipped.get('1')).toMatch(/estimate/);
  expect(result.skipped.get('10')).toMatch(/Unavailable/);
});
