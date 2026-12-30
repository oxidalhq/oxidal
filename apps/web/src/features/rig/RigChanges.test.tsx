// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { CompareToggle } from '@oxidal/design-system/widgets/versions';

import { useRigChangeTools } from './RigChanges';
import type { RigViewProps } from './useMixedRigSession';

afterEach(cleanup);

/** A playing rig with unsaved edits; `saved` is a knob's saved value, if any. */
function edited(saved?: number) {
  const control = {
    session: 's',
    source_revision: 'r',
    controls: [
      {
        target: { kind: 'lv2', node: 'echo', symbol: 'mix' },
        label: 'Mix',
        value: 30,
        display: '30 %',
        saved,
      },
    ],
  };
  const props = {
    rig: { connected: true, changedNative: new Set(['0::amp']) },
    vm: {
      state: { control, phase: 'running' },
      nodes: [],
      changed: true,
      draftCount: 0,
      disabled: false,
    },
  };
  return renderHook(() => useRigChangeTools(props as unknown as RigViewProps))
    .result.current;
}

it('offers the saved sound only when a control can be switched to it', () => {
  expect(edited(20).compareDisabled).toBe(false);
  // Another amp is an unsaved edit without any saved control value.
  const swapped = edited();
  expect(swapped).toMatchObject({ showChanges: true, compareDisabled: true });
  render(<>{swapped.list}</>);
  expect(screen.getByText(/use Undo to hear the saved sound/)).toBeVisible();
});

it('cannot be pressed or reached by keyboard while it is off', () => {
  const change = vi.fn();
  render(<CompareToggle value="edited" onChange={change} disabled />);
  const saved = screen.getByRole('radio', { name: 'Saved' });
  expect(saved).toBeDisabled();
  fireEvent.click(saved);
  expect(change).not.toHaveBeenCalled();
});
