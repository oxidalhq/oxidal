// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { PresetActions } from '../patterns/rig-edit-history';
import { Inspector } from './rig-controls';
import { initialPreset } from './session-model';
import { useRigHistory } from './use-rig-history';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const preset = initialPreset('studio');
const versions = [{ name: 'Original', sound: preset.initial }];
function Editor({ role }: { role: string }) {
  const session = useRigHistory(preset, false, versions, () => {});
  const model = session.blocks.find((b) => b.role === role)!;
  const block = session.rig.find((b) => b.id === model.id)!;
  return (
    <>
      <Inspector
        model={model}
        adjust={(values) => session.change(model.id, values)}
        details={() => {}}
        {...session.controls(block)}
      />
      <PresetActions
        undo={session.canUndo ? session.undo : undefined}
        redo={session.canRedo ? session.redo : undefined}
      />
    </>
  );
}

it.each([
  ['delay', 'Time and feedback', 'Time', 'Feedback'],
  ['reverb', 'Decay and mix', 'Decay', 'Mix'],
] as const)(
  'commits both %s axes as one edit and cancels without touching the sliders',
  (role, handle, x, y) => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    render(<Editor role={role} />);
    const slider = (name: string) => screen.getByRole('slider', { name });
    const knob = slider(handle);
    const undo = screen.getByRole('button', { name: 'Undo' });
    const values = () =>
      [x, y].map((name) => slider(name).getAttribute('aria-valuenow'));
    const before = values();
    vi.spyOn(knob.parentElement!, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 100, 100),
    );
    // Start away from the centre. A horizontal gesture must keep the other axis.
    fireEvent.pointerDown(knob, { pointerId: 1, clientX: 15, clientY: 58 });
    fireEvent.pointerMove(knob, { pointerId: 1, clientX: 35, clientY: 58 });
    fireEvent.pointerUp(knob, { pointerId: 1 });
    expect(values()[0]).not.toBe(before[0]);
    expect(values()[1]).toBe(before[1]);
    fireEvent.click(undo);
    expect(values()).toEqual(before);
    const yMax = Number(slider(y).getAttribute('aria-valuemax'));
    function drag() {
      fireEvent.pointerDown(knob, { pointerId: 1, clientX: 15, clientY: 58 });
      fireEvent.pointerMove(knob, { pointerId: 1, clientX: 35, clientY: 25 });
    }
    drag();
    fireEvent.pointerCancel(knob, { pointerId: 1 });
    expect(values()).toEqual(before);
    expect(undo).toBeDisabled();
    drag();
    fireEvent.pointerUp(knob, { pointerId: 1 });
    const after = values();
    expect(after[0]).not.toBe(before[0]);
    expect(Number(after[1])).toBe(Math.round(Number(before[1]) + 0.33 * yMax));
    fireEvent.click(undo);
    expect(values()).toEqual(before);
    expect(undo).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(values()).toEqual(after);
  },
);
