// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { KnobScope } from './KnobScope';
import type { RigViewProps } from './useMixedRigSession';

afterEach(cleanup);
const scenes = [
  { id: 'clean', name: 'Clean' },
  { id: 'lead', name: 'Lead' },
];
const view = {
  rig: { knobScope: 'scene', setKnobScope: vi.fn() },
  vm: {
    soundingScene: scenes[0],
    state: { control: { scenes: { scenes } } },
  },
} as unknown as RigViewProps;

it('does not promise a scene knobs that every scene shares', () => {
  render(<KnobScope {...view} knobs={[{ label: 'Pitch', own: false }]} />);
  expect(
    screen.getByRole('button', { name: 'On or off: Clean only' }),
  ).toBeVisible();
  expect(screen.getByText('These knobs change every scene.')).toBeVisible();
});

it('names the scene for knobs it keeps', () => {
  render(<KnobScope {...view} knobs={[{ label: 'Mix', own: true }]} />);
  expect(
    screen.getByRole('button', { name: 'Changes: Clean only' }),
  ).toBeVisible();
});
