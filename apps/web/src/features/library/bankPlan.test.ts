// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { SetOrder } from '../../api';
import { nextRigs, planBank, savedGroup, wholeBank } from './bankPlan';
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
  ).toEqual([
    '10',
    ...Array.from({ length: 9 }, (_, i) => String(i + 1)),
    ...Array.from({ length: 13 }, (_, i) => String(i + 11)),
  ]);
  expect(
    planBank(bank, '6', rigs, { upcoming: nextRigs(order, '6') }).plan.slice(
      0,
      4,
    ),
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

it('plans all 32 in render order and restores the same lanes from Atlas', () => {
  const slots = Array.from({ length: 32 }, (_, i) => ({
    id: String(i),
    revision: String(i),
    pinned: false,
  }));
  const weights = slots.map((e) => ({
    ...e,
    native_instances: 3,
    lv2_instances: 5,
  }));
  expect(planBank(slots, '0', weights, {}).plan).toHaveLength(31);
  const { planned, position } = wholeBank(slots, '0');
  expect(position).toBe(0);
  expect(planned).toHaveLength(31);
  const order = ['0', ...planned];
  expect(new Set(order)).toEqual(new Set(slots.map((e) => e.revision)));
  expect(order.indexOf('24') % 4).not.toBe(order.indexOf('29') % 4);
  const configured = {
    revision: 'atlas',
    active_position: 32,
    prepared: order.map((revision) => ({ revision, recall: null })),
  } as never;
  expect(savedGroup(slots, 'atlas', configured)).toEqual(order);
  // The rig from outside the bank runs last, off the first rig's lane.
  const beside = wholeBank(slots, 'atlas');
  expect(new Set(beside.planned)).toEqual(new Set(order));
  expect(beside.position).toBe(32);
  expect(beside.planned.indexOf('0') % 4).not.toBe(32 % 4);
  expect(
    planBank(slots, 'atlas', weights.slice(1), {}).skipped.get('0'),
  ).toMatch(/Unavailable/);
});

it('loads every available preset, pinned ones first, and keeps the place of the playing one', () => {
  const { planned, position } = wholeBank(bank, '2', {
    available: (id) => id !== '3',
  });
  expect(planned).toHaveLength(22);
  expect(planned.slice(0, 4)).toEqual(['10', '0', '1', '4']);
  expect(position).toBe(3);
});

it('keeps a group that was loaded before, but does not make one up', () => {
  const configured = (revision: string, prepared: string[]) =>
    ({
      revision,
      active_position: 0,
      prepared: prepared.map((id) => ({ revision: id, recall: null })),
    }) as never;
  expect(savedGroup(bank, '1', configured('0', ['1', '2']))).toEqual([
    '0',
    '2',
  ]);
  // Back from a preset outside the bank, nothing was loaded beside it.
  expect(savedGroup(bank, '1', configured('outside', []))).toBeUndefined();
  expect(savedGroup(bank, '1', null)).toBeUndefined();
});
