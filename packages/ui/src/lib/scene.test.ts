// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { describe, expect, it } from 'vitest';

import { FOUR_JOBS, FOUR_SCENES } from '../widgets/scene-editor.fixtures';
import { blocksOf, isSplit, updateBlock } from './route';
import { applyScene, splitSceneEdit } from './scene';

const verse = FOUR_SCENES[0]!;

describe('editing a scene from the chain', () => {
  it('sends on or off to the scene and keeps the preset as it was', () => {
    const shown = applyScene(FOUR_JOBS, verse);
    const next = updateBlock(shown, 'cab-gb', (b) => ({ ...b, on: false }));
    const edit = splitSceneEdit(next, FOUR_JOBS, verse);
    expect(edit.scene.on['cab-gb']).toBe(false);
    expect(blocksOf(edit.route).find((b) => b.id === 'cab-gb')?.on).toBe(true);
  });

  it('sends branch levels to the scene', () => {
    const shown = applyScene(FOUR_JOBS, verse);
    const next = shown.map((s) =>
      isSplit(s) ? { ...s, levels: [0, -3, -60, -10] } : s,
    );
    const edit = splitSceneEdit(next, FOUR_JOBS, verse);
    expect(edit.scene.levels.jobs).toEqual([0, -3, -60, -10]);
    const split = edit.route.find(isSplit);
    expect(split?.levels).toEqual([0, -60, -60, -8]);
  });

  it('sends settings to the scene, leaving the preset as it was', () => {
    const shown = applyScene(FOUR_JOBS, verse);
    const next = updateBlock(shown, 'ts9', (b) => ({
      ...b,
      controls: b.controls.map((c) => ({ ...c, value: 9 })),
    }));
    const edit = splitSceneEdit(next, FOUR_JOBS, verse);
    const ts9 = blocksOf(edit.route).find((b) => b.id === 'ts9')!;
    expect(ts9.controls.some((c) => c.value === 9)).toBe(false);
    expect(edit.scene.values?.ts9?.['input-gain']).toBe(9);
    expect(edit.scene.on.ts9).toBe(false);
    const heard = blocksOf(applyScene(edit.route, edit.scene)).find(
      (b) => b.id === 'ts9',
    )!;
    expect(heard.controls.every((c) => c.value === 9)).toBe(true);
  });
});
