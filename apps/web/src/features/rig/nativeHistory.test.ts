// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { describe, expect, it } from 'vitest';

import type { RigAudioState } from '../../api';
import {
  changedNativeBlocks,
  nativeStep,
  observeNative,
} from './nativeHistory';

const parameter = 'block:amp:slimSize';
function running(
  session: string,
  values: number[],
  checkpoints = true,
  source = 'preset',
) {
  return {
    phase: 'running',
    configured: { revision: source },
    control: {
      session,
      source_revision: source,
      revision: 1,
      authoring: values.map((value, index) => ({
        node: String(index),
        status: {
          can_undo: checkpoints && value === 1,
          can_redo: checkpoints && value === 0 && session !== 'initial',
          settings: [{ target: parameter, value }],
        },
      })),
    },
  } as unknown as RigAudioState;
}
function change(node: string, session = 'initial') {
  return {
    command: {
      node,
      session,
      expected_revision: 1,
      action: { kind: 'parameter' as const, parameter, value: 1 },
    },
  };
}

describe('Focus NAM history', () => {
  const start = observeNative(null, running('initial', [0, 0]))!;
  const first = observeNative(start, running('a', [1, 0]), change('0'))!;
  it('follows confirmed changes across replacement workers and selection', () => {
    const pending = observeNative(
      first,
      { ...running('a', [1, 0]), phase: 'starting', control: null },
      change('1', 'a'),
    )!;
    expect(nativeStep(pending, first.control, -1)).toBeUndefined();
    const both = observeNative(pending, running('b', [1, 1]))!;
    expect([...changedNativeBlocks(both)]).toEqual(['0::amp', '1::amp']);
    const undo = nativeStep(both, both.control, -1, '0')!;
    expect(undo).toMatchObject({
      node: '1',
      session: 'b',
      action: { kind: 'undo' },
    });
    const once = observeNative(both, running('c', [1, 0]), { command: undo })!;
    expect([...changedNativeBlocks(once)]).toEqual(['0::amp']);
    const undoFirst = nativeStep(once, once.control, -1, '1')!;
    expect(undoFirst.node).toBe('0');
    const twice = observeNative(once, running('d', [0, 0]), {
      command: undoFirst,
    })!;
    expect(changedNativeBlocks(twice).size).toBe(0);
    const redo = nativeStep(twice, twice.control, 1, '1')!;
    expect(redo).toMatchObject({ node: '0', action: { kind: 'redo' } });
    const again = observeNative(twice, running('e', [1, 0]), {
      command: redo,
    })!;
    expect(nativeStep(again, again.control, 1, '0')?.node).toBe('1');
  });
  it('can restore a confirmed size without a worker checkpoint', () => {
    const full = observeNative(
      start,
      running('a', [1, 0], false),
      change('0'),
    )!;
    const undo = nativeStep(full, full.control, -1)!;
    expect(undo.action).toEqual({ kind: 'parameter', parameter, value: 0 });
    const lite = observeNative(full, running('b', [0, 0], false), {
      command: undo,
      direction: -1,
    })!;
    expect(nativeStep(lite, lite.control, 1)?.action).toEqual(
      change('0').command.action,
    );
    expect(changedNativeBlocks(lite).size).toBe(0);
  });
  it('does not reuse history after a save, a new session, or a rejected edit', () => {
    expect(nativeStep(first, start.control, -1)).toBeUndefined();
    for (const state of [
      running('a', [1, 0], false, 'saved'),
      running('other', [0, 0], false),
    ]) {
      const fresh = observeNative(first, state)!;
      expect(nativeStep(fresh, fresh.control, -1)).toBeUndefined();
      expect(changedNativeBlocks(fresh).size).toBe(0);
    }
    const refused = observeNative(
      start,
      running('initial', [0, 0]),
      change('0'),
    )!;
    expect(refused.pending).toBeUndefined();
    expect(refused.past).toHaveLength(0);
  });
  it('discards redo from another host after a new edit', () => {
    const undo = nativeStep(first, first.control, -1)!;
    const back = observeNative(first, running('b', [0, 0]), { command: undo })!;
    const branch = observeNative(back, running('c', [0, 1]), change('1', 'b'))!;
    expect(nativeStep(branch, branch.control, 1, '0')).toBeUndefined();
  });
});
