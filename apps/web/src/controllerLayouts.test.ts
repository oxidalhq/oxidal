// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import {
  applyLayout,
  layoutConflicts,
  profiles,
  sameMessage,
} from './controllerLayouts';

const layout = (profile: string, id: string) =>
  profiles.find((p) => p.id === profile)!.layouts.find((l) => l.id === id)!;
const ref = { kind: 'rig', id: 'a'.repeat(64) } as const;

it('never claims the pedal bank combinations and keeps A–D as program recall', () => {
  const choc = profiles.find((p) => p.id === 'chocolate')!;
  expect(choc.setup.join(' ')).toMatch(/CC 2 and CC 3/);
  for (const l of choc.layouts)
    for (const row of l.switches) expect(row.sends).toMatch(/^Program/);
  const steps = layout('chocolate', 'presets-steps');
  expect(steps.navigation).toEqual({
    previous: { program: 2, controller: null },
    next: { program: 3, controller: null },
  });
});

it('applies only the template and navigation, leaving the rest as is', () => {
  const current = {
    template: { scene_buttons: 8 as const, first_controller: 50 },
    navigation: { next: { program: 1, controller: null } },
  };
  expect(applyLayout(current, layout('chocolate', 'presets'))).toEqual(current);
  const hybrid = applyLayout(current, layout('generic', 'hybrid'));
  expect(hybrid.template).toEqual({ scene_buttons: 2, first_controller: 16 });
  expect(hybrid.navigation).toEqual({
    previous: { program: null, controller: 18 },
    next: { program: null, controller: 19 },
  });
});

it('names existing mappings that already use a number the layout needs', () => {
  const map = {
    entries: [
      {
        entry: ref,
        bindings: [{ scene: 'lead', program: null, controller: 18 }],
        branch_bindings: [
          { branch: 'x', controller: 19, mode: 'toggle' as const },
        ],
        parameter_bindings: [],
      },
    ],
  };
  const found = layoutConflicts(
    map,
    layout('generic', 'hybrid'),
    () => 'Stage Rig',
  );
  expect(found).toEqual(['CC 18 · Stage Rig', 'CC 19 · Stage Rig']);
  expect(
    layoutConflicts(map, layout('generic', 'scenes-4'), () => 'x'),
  ).toEqual([]);
});

it('saves the current template and triggers under a unique readable id', async () => {
  const { layoutFromCurrent, savedToLayout, describeSaved } =
    await import('./controllerLayouts');
  const current = {
    template: { scene_buttons: 2 as const, first_controller: 40 },
    navigation: { next: { program: 3, controller: null } },
  };
  const first = layoutFromCurrent(current, 'chocolate', 'Stage Setup!', []);
  expect(first.id).toBe('stage-setup');
  expect(first.name).toBe('Stage Setup!');
  expect(
    layoutFromCurrent(current, 'chocolate', 'Stage Setup', ['stage-setup']).id,
  ).toBe('stage-setup-2');
  expect(layoutFromCurrent({}, 'generic', '???', []).id).toBe('layout');
  expect(describeSaved(first)).toBe(
    '2 scene buttons · CC 40–41 · Next Program 4',
  );
  // Applying a saved layout replaces all three triggers, so a missing one clears.
  const applied = applyLayout(
    {
      template: undefined,
      navigation: { mute: { program: null, controller: 9 } },
    },
    savedToLayout(first),
  );
  expect(applied.navigation).toEqual({
    previous: null,
    next: { program: 3, controller: null },
    mute: null,
    boost: null,
    protect: null,
    tuner: null,
  });
});

it('recognizes a switch press and ignores its release and other switches', () => {
  const row = layout('generic', 'hybrid').switches[2]!;
  expect(sameMessage(row, { kind: 'control', controller: 18, value: 0 })).toBe(
    false,
  );
  expect(
    sameMessage(row, { kind: 'control', controller: 18, value: 127 }),
  ).toBe(true);
  const program = layout('chocolate', 'presets').switches[0]!;
  expect(sameMessage(program, { kind: 'program', program: 1 })).toBe(false);
  expect(sameMessage(program, { kind: 'program', program: 0 })).toBe(true);
});
