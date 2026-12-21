// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { diffRoutes } from '../lib/route-diff';
import { tempoFromTaps } from '../lib/tempo';
import { SERIAL_ROUTE } from '../patterns/rig.fixtures';
import type { BlockModel } from './block-editor';
import { CONTROLLERS } from './controllers';
import { Footswitches, type StageState } from './footswitches';
import { RouteView } from './route-view';
import { ChangeList, VersionPicker } from './versions';
import { VisualControl } from './visual-control';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const STATE: StageState = {
  scene: 'a',
  scenes: [
    { id: 'a', name: 'Clean' },
    { id: 'b', name: 'Crunch' },
  ],
  blocks: { echo: { label: 'Echo', on: false } },
  boost: false,
  tuner: false,
  playing: false,
  loop: false,
  bpm: 96,
};

it('footswitches show the tap and hold actions and fire them', () => {
  vi.useFakeTimers();
  const action = vi.fn();
  render(
    <Footswitches profile={CONTROLLERS[0]!} state={STATE} onAction={action} />,
  );
  const a = screen.getByRole('button', {
    name: 'A Clean Hold · Boost',
  });
  expect(a).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: /^B Crunch/ }));
  expect(action).toHaveBeenLastCalledWith({ kind: 'scene', scene: 'b' });
  const c = screen.getByRole('button', {
    name: 'C Previous Hold · Tuner',
  });
  fireEvent.pointerDown(c, { isPrimary: true, button: 0 });
  act(() => {
    vi.advanceTimersByTime(500);
  });
  fireEvent.pointerUp(c);
  fireEvent.click(c);
  expect(action).toHaveBeenLastCalledWith({ kind: 'tuner' });
  expect(action).not.toHaveBeenCalledWith({ kind: 'previous' });
});

it('ends a held Freeze on key release or unmount without firing the tap', () => {
  vi.useFakeTimers();
  const press = vi.fn();
  const release = vi.fn();
  const tap = vi.fn();
  const { unmount } = render(
    <Footswitches
      profile={CONTROLLERS[0]!}
      state={STATE}
      onAction={tap}
      overrides={{ 1: { hold: { label: 'Freeze', run: press, release } } }}
    />,
  );
  const pad = screen.getByRole('button', { name: 'A Clean Hold · Freeze' });
  fireEvent.keyDown(pad, { key: ' ' });
  act(() => vi.advanceTimersByTime(500));
  fireEvent.keyDown(pad, { key: ' ', repeat: true });
  fireEvent.keyUp(pad, { key: ' ' });
  expect(press).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
  fireEvent.pointerDown(pad, { isPrimary: true, button: 0 });
  act(() => vi.advanceTimersByTime(500));
  unmount();
  expect(press).toHaveBeenCalledTimes(2);
  expect(release).toHaveBeenCalledTimes(2);
  expect(tap).not.toHaveBeenCalled();
});

it('every controller profile draws one tile per switch', () => {
  for (const profile of CONTROLLERS) {
    const { unmount } = render(
      <Footswitches profile={profile} state={STATE} onAction={() => {}} />,
    );
    expect(
      screen.getAllByRole('button', { name: /^[A-Z0-9▲▼] / }),
    ).toHaveLength(profile.switches.length);
    unmount();
  }
});

it('works out a tempo from taps', () => {
  expect(tempoFromTaps([0])).toBeNull();
  expect(tempoFromTaps([0, 500, 1000, 1500])).toBe(120);
  expect(tempoFromTaps([0, 625, 1250])).toBe(96);
});

it('lists what changed since the version was saved and undoes one change', async () => {
  const user = userEvent.setup();
  const edited = SERIAL_ROUTE.map((s) => {
    const b = s as BlockModel;
    if (b.id === 'echo')
      return {
        ...b,
        on: true,
        controls: b.controls.map((c) =>
          c.id === 'mix' ? { ...c, value: 40 } : c,
        ),
      };
    return b;
  });
  const changes = diffRoutes(SERIAL_ROUTE as BlockModel[], edited);
  expect(changes.map((c) => c.kind)).toEqual(['bypass', 'value']);
  const revert = vi.fn();
  render(<ChangeList changes={changes} onRevert={revert} />);
  expect(screen.getByText('Echo · Mix 25 % → 40 %')).toBeVisible();
  await user.click(screen.getByRole('button', { name: /Undo: Echo · Mix/ }));
  expect(revert).toHaveBeenCalledWith(
    expect.objectContaining({ control: 'mix', from: 25 }),
  );
});

it('saves an edit as a new named version', async () => {
  const user = userEvent.setup();
  const saveAs = vi.fn();
  render(
    <VersionPicker
      presetName="Rhythm section"
      versions={[{ id: 'default', name: 'Default', isDefault: true }]}
      current="default"
      changes={2}
      onSelect={() => {}}
      onSave={() => {}}
      onSaveAs={saveAs}
      onMakeDefault={() => {}}
      onDiscard={() => {}}
    />,
  );
  await user.click(screen.getByRole('button', { name: /Default/ }));
  await user.click(
    screen.getByRole('button', { name: 'Save as a new version…' }),
  );
  await user.click(screen.getByRole('button', { name: 'Friday gig' }));
  await user.click(screen.getByRole('button', { name: 'Save version' }));
  expect(saveAs).toHaveBeenCalledWith('Friday gig');
});

it('the drawing is a slider for the keyboard', async () => {
  const user = userEvent.setup();
  const onControl = vi.fn();
  const echo = SERIAL_ROUTE.find(
    (s) => (s as BlockModel).id === 'echo',
  ) as BlockModel;
  render(
    <VisualControl
      kind={echo.kind}
      role={echo.role}
      controls={echo.controls}
      onControl={onControl}
    />,
  );
  const handle = screen.getByRole('slider', { name: 'Time and feedback' });
  handle.focus();
  await user.keyboard('{ArrowUp}');
  expect(onControl).toHaveBeenCalledWith('feedback', expect.any(Number));
  expect(onControl.mock.calls.at(-1)![1]).toBeGreaterThan(35);
});

it('plots normalized capture controls at their actual positions and follows readback', () => {
  const onControl = vi.fn();
  const controls = ['Input gain', 'Output gain', 'Mix'].map((label, index) => ({
    id: `block:amp:${index}`,
    label,
    value: 0.5,
    min: 0,
    max: 1,
    step: 0.001,
  }));
  const { container, rerender } = render(
    <VisualControl kind="amp" controls={controls} onControl={onControl} />,
  );
  expect(screen.getByText('Control values · drag vertically')).toBeVisible();
  expect(container.querySelector('polyline')).toBeNull();
  const guides = () =>
    [...container.querySelectorAll('[data-control-guide]')].map((guide) => [
      guide.getAttribute('x1'),
      guide.getAttribute('y2'),
    ]);
  expect(guides()).toEqual([
    ['25', '50'],
    ['50', '50'],
    ['75', '50'],
  ]);
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Input gain' }), {
    key: 'ArrowUp',
  });
  expect(onControl).toHaveBeenCalledWith('block:amp:0', 0.55);
  const plot = container.querySelector(
    '[data-slot="parameter-plot"]',
  )!.parentElement!;
  vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 200,
    height: 100,
    right: 200,
    bottom: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  const input = screen.getByRole('slider', { name: 'Input gain' });
  fireEvent(
    input,
    new MouseEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 50 }),
  );
  fireEvent(
    input,
    new MouseEvent('pointermove', { bubbles: true, clientX: 50, clientY: 30 }),
  );
  fireEvent(input, new MouseEvent('pointerup', { bubbles: true }));
  expect(onControl).toHaveBeenLastCalledWith('block:amp:0', 0.75);
  rerender(
    <VisualControl
      kind="amp"
      controls={controls.map((c, index) => ({
        ...c,
        value: index === 2 ? 0.75 : 0.5,
      }))}
      onControl={onControl}
      disabled
    />,
  );
  expect(guides()).toEqual([
    ['25', '50'],
    ['50', '50'],
    ['75', '30'],
  ]);
  expect(screen.getByRole('slider', { name: 'Mix' })).toHaveAttribute(
    'aria-valuenow',
    '0.75',
  );
  expect(screen.getByText('Mix 0.75')).toBeVisible();
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Mix' }), {
    key: 'ArrowUp',
  });
  expect(onControl).toHaveBeenCalledTimes(2);
});

it('keeps graph adjustments aligned with a control range whose minimum is offset', () => {
  const onControl = vi.fn();
  render(
    <VisualControl
      kind="amp"
      controls={[
        {
          id: 'gain',
          label: 'Gain',
          value: 0.7,
          min: 0.3,
          max: 4.3,
          step: 0.2,
        },
      ]}
      onControl={onControl}
    />,
  );
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Gain' }), {
    key: 'ArrowUp',
  });
  expect(onControl).toHaveBeenCalledWith('gain', expect.any(Number));
  expect(onControl.mock.calls[0]![1]).toBeCloseTo(0.9);
});

it('keeps a modulation preview within its graph at real percentage ranges', () => {
  const controls = [
    { id: 'rate', label: 'Rate', value: 2, min: 0.05, max: 12 },
    { id: 'depth', label: 'Depth', value: 100, min: 0, max: 100 },
  ];
  const { container, rerender } = render(
    <VisualControl
      kind="mod"
      role="mod"
      controls={controls}
      onControl={() => {}}
    />,
  );
  const curve = container.querySelector('path.stroke-current')!;
  const deep = curve.getAttribute('d')!;
  const numbers = deep.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  const ys = numbers.filter((_, index) => index % 2 === 1);
  expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...ys)).toBeLessThanOrEqual(56);
  rerender(
    <VisualControl
      kind="mod"
      role="mod"
      controls={[controls[0]!, { ...controls[1]!, value: 20 }]}
      onControl={() => {}}
    />,
  );
  expect(curve.getAttribute('d')).not.toBe(deep);
});

it('holding a block hears the rig without it, and a short tap selects', () => {
  vi.useFakeTimers();
  const audition = vi.fn();
  const select = vi.fn();
  render(
    <RouteView
      route={SERIAL_ROUTE}
      onChange={() => {}}
      onSelect={select}
      onAudition={audition}
      orientation="horizontal"
    />,
  );
  const echo = screen.getByRole('button', { name: /^Echo .* Off/ });
  fireEvent.pointerDown(echo);
  act(() => {
    vi.advanceTimersByTime(400);
  });
  expect(audition).toHaveBeenLastCalledWith('echo');
  fireEvent.pointerUp(echo);
  fireEvent.click(echo);
  expect(audition).toHaveBeenLastCalledWith(null);
  expect(select).not.toHaveBeenCalled();
  const amp = screen.getByRole('button', { name: /Plexi 50/ });
  fireEvent.pointerDown(amp);
  fireEvent.pointerUp(amp);
  fireEvent.click(amp);
  expect(select).toHaveBeenCalledWith('amp');
});

it('cancels a lifted route block without committing a move', () => {
  vi.useFakeTimers();
  const change = vi.fn();
  render(
    <RouteView
      editing
      route={SERIAL_ROUTE}
      onChange={change}
      onSelect={() => {}}
      orientation="horizontal"
    />,
  );
  const echo = screen.getByRole('button', { name: /^Echo .* Off/ });
  for (const cancel of ['escape', 'pointer'] as const) {
    fireEvent.pointerDown(echo, { pointerId: 4 });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(echo).toHaveAttribute('data-lifted', 'true');
    if (cancel === 'escape') fireEvent.keyDown(window, { key: 'Escape' });
    else fireEvent.pointerCancel(echo, { pointerId: 4 });
    expect(echo).not.toHaveAttribute('data-lifted');
    fireEvent.pointerUp(echo, { pointerId: 4 });
    expect(change).not.toHaveBeenCalled();
  }
});

it('keeps the unmoved axis exact while dragging a graph point', () => {
  const onControl = vi.fn();
  const echo = SERIAL_ROUTE.find(
    (s) => (s as BlockModel).id === 'echo',
  ) as BlockModel;
  // Echo's Feedback runs 0–110 with a 0.11 step: recomputing 35 from the
  // dot's position snaps it to 34.98.
  const controls = echo.controls.map((c) =>
    c.id === 'feedback' ? { ...c, min: 0, max: 110, step: 0.11, value: 35 } : c,
  );
  const feedback = 35;
  const rect = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width: 240, height: 120 } as DOMRect);
  HTMLElement.prototype.setPointerCapture ??= () => {};
  render(
    <VisualControl
      kind={echo.kind}
      role={echo.role}
      controls={controls}
      onControl={onControl}
    />,
  );
  const handle = screen.getByRole('slider', { name: 'Time and feedback' });
  fireEvent.pointerDown(handle, { pointerId: 1, clientX: 100, clientY: 60 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 140, clientY: 60 });
  // A purely horizontal drag changes Time and leaves Feedback as it was.
  expect(onControl).toHaveBeenCalledWith('feedback', feedback);
  const time = controls.find((c) => c.id === 'time')!.value;
  const moved = onControl.mock.calls.find(([id]) => id === 'time')![1];
  expect(moved).toBeGreaterThan(time);
  rect.mockRestore();
});

it('keeps graph point labels inside the plot near its edges', () => {
  const controls = ['Input gain', 'Output gain', 'Mix'].map((label, index) => ({
    id: String(index),
    label,
    value: [0.05, 0.5, 0.95][index]!,
    min: 0,
    max: 1,
    step: 0.001,
  }));
  const { container } = render(
    <VisualControl kind="amp" controls={controls} onControl={() => {}} />,
  );
  const labels = [
    ...container.querySelectorAll(
      '[data-label-side], span[aria-hidden="true"].whitespace-nowrap',
    ),
  ];
  const byText = (text: string) =>
    labels.find((label) => label.textContent === text)!;
  // A low point carries its label above, so it cannot drop below the plot.
  expect(byText('Input gain')).toHaveAttribute('data-label-above', 'true');
  expect(byText('Mix')).not.toHaveAttribute('data-label-above');
});

it('hides a graph label that would run into a neighbour until its point is reached', () => {
  const names = [
    'Delay',
    'Mod Frequency 1',
    'Mod Amplitude 1',
    'Mod Frequency 2',
  ];
  const controls = names.map((label, index) => ({
    id: String(index),
    label,
    value: 0.1,
    min: 0,
    max: 1,
    step: 0.001,
  }));
  // Labels 1 and 2 overlap; label 3 overlaps 2 but not 1, which stays.
  const at: Record<string, [number, number]> = {
    '0': [0, 40],
    '1': [50, 140],
    '2': [120, 200],
    '3': [190, 270],
  };
  const rect = vi
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: Element) {
      const id = (this as HTMLElement).dataset?.graphLabel;
      const [left, right] = id ? at[id]! : [0, 0];
      return DOMRect.fromRect({
        x: left,
        y: 10,
        width: right - left,
        height: 12,
      });
    });
  const { container } = render(
    <VisualControl kind="amp" controls={controls} onControl={() => {}} />,
  );
  const crowded = names.map((name) =>
    [...container.querySelectorAll<HTMLElement>('[data-graph-label]')]
      .find((label) => label.textContent === name)!
      .hasAttribute('data-crowded'),
  );
  expect(crowded).toEqual([false, false, true, false]);
  rect.mockRestore();
});

it('jumps a graph point to either end of its range with Home and End', () => {
  const onControl = vi.fn();
  render(
    <VisualControl
      kind="amp"
      controls={[
        { id: 'gain', label: 'Gain', value: 0.4, min: 0, max: 1, step: 0.01 },
      ]}
      onControl={onControl}
    />,
  );
  const point = screen.getByRole('slider', { name: 'Gain' });
  fireEvent.keyDown(point, { key: 'End' });
  expect(onControl).toHaveBeenLastCalledWith('gain', 1);
  fireEvent.keyDown(point, { key: 'Home' });
  expect(onControl).toHaveBeenLastCalledWith('gain', 0);
});

it('rounds a graph value to the digits a reader can use', () => {
  render(
    <VisualControl
      kind="time"
      role="reverb"
      controls={[
        {
          id: 'decay',
          label: 'Decay',
          unit: 's',
          value: 8.5459,
          min: 0.1,
          max: 20,
          step: 0.0001,
        },
        {
          id: 'mix',
          label: 'Mix',
          unit: '%',
          value: 65.3,
          min: 0,
          max: 100,
          step: 0.0001,
        },
      ]}
      onControl={() => {}}
    />,
  );
  expect(screen.getByText('Decay 8.55 s · Mix 65.3 %')).toBeVisible();
});
