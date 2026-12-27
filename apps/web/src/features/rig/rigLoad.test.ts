// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { RigDocument } from '../../api';
import {
  pathBlocks,
  rigBlockGuide,
  rigLoadFor,
  rigLoadTitle,
  rigParts,
  rigPartsTitle,
  rigPartsValue,
  tone3000Blocks,
} from './rigLoad';

it('shows nothing for a regular chain at the saved buffer', () => {
  expect(rigLoadFor(0, 64)).toBeNull();
  // An amp, a cab and a few pedals sit well inside the guide at 64 frames.
  expect(rigLoadFor(6, 64)).toBeNull();
  expect(rigLoadFor(10, 64)).toBeNull();
  expect(rigLoadFor(11, 64)).not.toBeNull();
  // No saved buffer, no guess.
  expect(rigLoadFor(30, null)).toBeNull();
  expect(rigLoadFor(30, undefined)).toBeNull();
});

it('follows the saved buffer, not a fixed 64 frames', () => {
  expect(rigLoadFor(17, 64)).not.toBeNull();
  expect(rigLoadFor(17, 128)).not.toBeNull();
  expect(rigLoadFor(17, 192)).toBeNull();
  expect(rigLoadFor(17, 64)!.suggestedFrames).toBe(192);
  expect(rigLoadFor(17, 64)!.frames).toBe(64);
});

it('is bound by the processor, so a bigger buffer helps less than its length', () => {
  // Measured: the guide grows far slower than the buffer does.
  expect(rigBlockGuide(64)).toBe(10);
  expect(rigBlockGuide(128)).toBe(15);
  expect(rigBlockGuide(256)).toBe(19);
  expect(rigBlockGuide(256) / rigBlockGuide(64)).toBeLessThan(2);
  // The nine factory presets, 30 models, are over it at every offered buffer.
  for (const frames of [64, 128, 256, 512])
    expect(rigLoadFor(30, frames)).not.toBeNull();
  expect(rigLoadFor(30, 64)!.suggestedFrames).toBeNull();
  expect(rigLoadFor(400, 64)!.suggestedFrames).toBeNull();
});

it('words the reading as a multiple of the guide, with plain advice', () => {
  const load = rigLoadFor(27, 64)!;
  expect(rigLoadTitle(load)).toContain('About 27 TONE3000 blocks');
  expect(rigLoadTitle(load)).toContain('Playing is still allowed');
  expect(rigLoadTitle(load)).toContain('Settings › Audio');
});

const manifest = (
  nodes: Array<{ id: string; instance: string; bypassed?: boolean }>,
) =>
  ({
    resources: [
      { id: 'r-a', sha256: 'a'.repeat(64) },
      { id: 'r-b', sha256: 'b'.repeat(64) },
    ],
    tone3000: {
      instances: [
        { id: 'i-a', preset: 'r-a' },
        { id: 'i-b', preset: 'r-b' },
      ],
    },
    oxidal: {
      graph: {
        nodes: [
          ...nodes.map((n) => ({ kind: 'tone3000', ...n })),
          { id: 'fx', kind: 'lv2', instance: 'fx' },
        ],
      },
    },
  }) as unknown as RigDocument['manifest'];

it('adds the blocks of presets that play and skips bypassed ones', () => {
  const sizes = new Map([
    ['a'.repeat(64), 3],
    ['b'.repeat(64), 5],
  ]);
  expect(
    tone3000Blocks(
      manifest([
        { id: 'n1', instance: 'i-a' },
        { id: 'n2', instance: 'i-b' },
      ]),
      sizes,
    ),
  ).toBe(8);
  // The same preset in two parallel paths plays twice.
  expect(
    tone3000Blocks(
      manifest([
        { id: 'n1', instance: 'i-a' },
        { id: 'n2', instance: 'i-a' },
      ]),
      sizes,
    ),
  ).toBe(6);
  expect(
    tone3000Blocks(
      manifest([
        { id: 'n1', instance: 'i-a' },
        { id: 'n2', instance: 'i-b', bypassed: true },
      ]),
      sizes,
    ),
  ).toBe(3);
  // A preset the library does not list counts as nothing.
  expect(
    tone3000Blocks(manifest([{ id: 'n1', instance: 'i-a' }]), new Map()),
  ).toBe(0);
});

it('counts the blocks on one path of a split, nested splits included', () => {
  const route = [
    'in',
    {
      split: 's1',
      merge: 'm1',
      gains: [1, 1],
      branches: [
        ['a'],
        [
          'b',
          {
            split: 's2',
            merge: 'm2',
            gains: [1, 1],
            branches: [['c'], ['d']],
          },
        ],
      ],
    },
  ];
  const byNode = new Map([
    ['a', 3],
    ['b', 4],
    ['c', 5],
    ['d', 6],
  ]);
  expect(pathBlocks(route, 's1', 0, byNode)).toBe(3);
  // The second path holds b and the whole inner split.
  expect(pathBlocks(route, 's1', 1, byNode)).toBe(15);
  expect(pathBlocks(route, 's2', 1, byNode)).toBe(6);
  expect(pathBlocks(route, 'missing', 0, byNode)).toBe(0);
  expect(pathBlocks(null, 's1', 0, byNode)).toBe(0);
});

it('counts what is on the rig, bypassed blocks included', () => {
  const block = (kind: string) => ({
    id: kind,
    lane: 'left',
    kind,
    title: '',
    gear: '',
  });
  const read = new Map([
    ['a'.repeat(64), [block('nam'), block('nam'), block('ir')]],
    ['b'.repeat(64), [block('nam')]],
  ]);
  const rig = {
    ...manifest([
      { id: 'n1', instance: 'i-a' },
      { id: 'n2', instance: 'i-b', bypassed: true },
    ]),
    extensions: {},
  };
  const parts = rigParts(rig, read)!;
  expect(parts).toEqual({ nams: 3, irs: 1, effects: 1 });
  expect(rigPartsValue(parts)).toBe('3 NAM · 1 FX');
  expect(rigPartsTitle(parts)).toContain('3 NAMs, 1 IR and 1 effect');
  // One preset not read yet: no half count.
  expect(rigParts(rig, new Map([['a'.repeat(64), []]]))).toBeNull();
  expect(rigPartsValue({ nams: 0, irs: 0, effects: 3 })).toBe('3 FX');
  expect(rigPartsValue({ nams: 0, irs: 0, effects: 0 })).toBeUndefined();
  // Oxidal's own helper nodes are not effects.
  expect(
    rigParts(
      {
        ...rig,
        extensions: { 'urn:oxidal:authoring': { internal_nodes: ['fx'] } },
      } as never,
      read,
    )!.effects,
  ).toBe(0);
});
