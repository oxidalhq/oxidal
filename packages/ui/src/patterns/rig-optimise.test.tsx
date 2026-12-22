// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen as page,
  within,
} from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import {
  RigPerformance,
  type ScreenRequest,
  type ScreenResult,
} from './rig-performance';

afterEach(cleanup);

const hash = 'f'.repeat(64);
type Row = ScreenResult['rows'][number];
// 64 frames at 48 kHz gives 1333 µs per block, so the p95 limit is 1067 µs.
const row = (change: Partial<Row> = {}): Row => ({
  revision: hash,
  scene: 'Lead',
  from: null,
  blocks: 100,
  p95_us: 500,
  peak_us: 700,
  late: 0,
  invalid: 0,
  peak_dbfs: -6,
  lufs: -25,
  ...change,
});
const result = (
  candidate: number,
  rows: Row[],
  total = 3,
  processing: ScreenResult['processing'] = { enabled: false },
): ScreenResult => ({ candidate, total, processing, rows });
const lite = { enabled: true, nam_size: 0, oversampling: 2 };
const button = (name: string) => page.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));

function setup(props: Partial<ComponentProps<typeof RigPerformance>> = {}) {
  const requests: {
    request: ScreenRequest;
    signal: AbortSignal;
    resolve: (value: ScreenResult) => void;
    reject: (error: Error) => void;
  }[] = [];
  const all = {
    initial: { enabled: false },
    instances: [
      { id: 'tone', name: 'Rig', blocks: [{ id: 'amp', name: 'A2', size: 1 }] },
    ],
    stream: { sample_rate: 48000, period_frames: 64, periods: 4 },
    apply: vi.fn(),
    close: vi.fn(),
    audio: vi.fn(),
    screen: vi.fn(
      (request: ScreenRequest, signal: AbortSignal) =>
        new Promise<ScreenResult>((resolve, reject) => {
          requests.push({ request, signal, resolve, reject });
        }),
    ),
    ...props,
  };
  const view = render(<RigPerformance {...all} />);
  if (!('screen' in props)) click('Optimise');
  return {
    ...all,
    requests,
    unmount: view.unmount,
    update: (next: typeof props) =>
      view.rerender(<RigPerformance {...all} {...next} />),
    answer: (index: number, value: ScreenResult) =>
      act(async () => requests[index]!.resolve(value)),
    fail: (index: number, message: string) =>
      act(async () => requests[index]!.reject(new Error(message))),
  };
}

it('stays hidden without a screening function', () => {
  setup({ screen: undefined });
  expect(page.queryByRole('button', { name: 'Optimise' })).toBeNull();
});

it('compares the saved rig first and previews a suitable option without applying it', async () => {
  const { requests, answer, apply, screen } = setup({
    initial: { enabled: false, target_frames: 64 },
  });
  expect(page.getByText(/competes for the Pi/)).toBeVisible();
  expect(screen).not.toHaveBeenCalled();
  fireEvent.click(page.getByRole('switch', { name: 'Keep oversampling' }));
  click('Test this rig');
  expect(requests[0]!.request).toEqual({
    kind: 'rig',
    strategy: 'balanced',
    locks: { size: false, rate: true, buffer: true },
    target_frames: 64,
    candidate: 0,
  });
  await answer(0, result(0, [row({ late: 4 })]));
  expect(page.getByText('Testing option 1 of 2…')).toBeVisible();
  await answer(1, result(1, [row()], 3, lite));
  expect(screen).toHaveBeenCalledTimes(2);
  expect(
    within(page.getByRole('region', { name: 'Current settings' })).getByText(
      'Late blocks in 1 of 1 checks',
    ),
  ).toBeVisible();
  expect(page.getByText(/Xruns only show while you play/)).toBeVisible();
  expect(button('Apply to rig')).toBeDisabled();
  click('Preview in draft');
  expect(apply).not.toHaveBeenCalled();
  expect(button('Test this rig')).toBeDisabled();
  click('Apply to rig');
  expect(apply).toHaveBeenCalledWith({ ...lite, target_frames: 64 });
});

it('stops when the current settings pass', async () => {
  const { answer, screen } = setup();
  click('Test this rig');
  await answer(0, result(0, [row()]));
  expect(page.getByText(/No change needed/)).toBeVisible();
  expect(screen).toHaveBeenCalledOnce();
  expect(page.queryByRole('button', { name: 'Preview in draft' })).toBeNull();
});

it.each<[string, Partial<Row>[]]>([
  ['No checks returned', []],
  ['Nothing measured', [{ blocks: 0 }]],
  ['Timing missing', [{ p95_us: NaN }]],
  ['Headroom 20% or less', [{ p95_us: 1067 }]],
  ['Late blocks', [{ late: 1 }]],
  ['Invalid samples', [{ invalid: 1 }]],
  ['Peak level missing', [{ peak_dbfs: -Infinity }]],
  ['Peak at 0 dBFS or above', [{ peak_dbfs: 0 }]],
  ['Loudness missing', [{ lufs: null }]],
  ['Silent', [{ lufs: -70 }]],
])('does not offer an option with: %s', async (issue, rows) => {
  const { answer } = setup();
  click('Test this rig');
  await answer(0, result(0, [row({ late: 1 })], 2));
  await answer(1, result(1, rows.map(row), 2, lite));
  expect(page.getByText(/No option passed/)).toBeVisible();
  const option = page.getByRole('region', { name: 'Option 1 · Lite · 2×' });
  expect(
    within(option).getByText((text) => text.startsWith(issue), {
      selector: 'li',
    }),
  ).toBeVisible();
  expect(page.queryByRole('button', { name: 'Preview in draft' })).toBeNull();
});

it('locks edits while testing, then cancels and ignores the late answer', async () => {
  const { requests, answer, screen } = setup();
  click('Test this rig');
  expect(page.getByRole('switch', { name: /Override/ })).toBeDisabled();
  expect(page.getByRole('combobox', { name: 'Target buffer' })).toBeDisabled();
  expect(button('Clear overrides')).toBeDisabled();
  click('Cancel test');
  expect(requests[0]!.signal.aborted).toBe(true);
  expect(page.getByText('Test cancelled. Nothing changed.')).toBeVisible();
  await answer(0, result(0, [row({ late: 1 })]));
  expect(screen).toHaveBeenCalledOnce();
  expect(page.queryByRole('region', { name: 'Current settings' })).toBeNull();
  expect(page.getByRole('switch', { name: /Override/ })).toBeEnabled();
});

it('keeps the first result when a later test fails, and can run again', async () => {
  const { answer, fail, screen } = setup();
  click('Test this rig');
  await answer(0, result(0, [row({ late: 1 })]));
  await fail(1, 'The test worker stopped.');
  expect(page.getByRole('alert')).toHaveTextContent('The test worker stopped.');
  expect(page.getByRole('region', { name: 'Current settings' })).toBeVisible();
  click('Test this rig');
  expect(screen).toHaveBeenCalledTimes(3);
  expect(page.queryByRole('alert')).toBeNull();
});

it('tests a bank once and names its rigs without showing revisions', async () => {
  const { requests, answer, screen } = setup({
    bankNames: { [hash]: 'Night Drive' },
  });
  click('Test bank');
  expect(requests[0]!.request.kind).toBe('bank');
  await answer(
    0,
    result(0, [
      row({ from: 'e'.repeat(64), lufs: null }),
      row({ revision: 'e'.repeat(64) }),
    ]),
  );
  expect(screen).toHaveBeenCalledOnce();
  click('Scenes and transitions (2)');
  expect(page.getByText(/Rig 2 → Night Drive · Lead/)).toHaveTextContent(
    'loudness Missing',
  );
  expect(page.getByText(/Rig 2 · Lead/)).toBeVisible();
  expect(document.body).not.toHaveTextContent(/[ef]{64}/);
});

it('asks for saved processing and a matching active buffer', () => {
  const { update } = setup();
  fireEvent.click(page.getByRole('switch', { name: /Override/ }));
  expect(button('Test this rig')).toBeDisabled();
  expect(page.getByText(/Tests start from the saved rig/)).toBeVisible();
  fireEvent.click(page.getByRole('switch', { name: /Override/ }));
  expect(button('Test this rig')).toBeEnabled();
  update({ stream: null });
  expect(button('Test bank')).toBeDisabled();
  cleanup();
  setup({ initial: { enabled: false, target_frames: 128 } });
  expect(button('Test this rig')).toBeDisabled();
  expect(page.getByText(/Change it in Audio settings first/)).toBeVisible();
});

it('drops a preview when the tested stream changes', async () => {
  const { answer, update } = setup();
  click('Test this rig');
  await answer(0, result(0, [row({ late: 1 })]));
  await answer(1, result(1, [row()], 3, lite));
  click('Preview in draft');
  expect(button('Apply to rig')).toBeEnabled();
  update({ stream: { sample_rate: 48000, period_frames: 128, periods: 4 } });
  expect(button('Apply to rig')).toBeDisabled();
  expect(page.queryByRole('button', { name: 'Preview in draft' })).toBeNull();
  expect(page.getByText(/settings changed. Test again/)).toBeVisible();
});

it('aborts when the rig changes, the sheet closes or it unmounts', () => {
  const { requests, update, close, unmount } = setup();
  click('Test this rig');
  update({ initial: lite });
  expect(requests[0]!.signal.aborted).toBe(true);
  update({});
  click('Test this rig');
  click('Close');
  expect(close).toHaveBeenCalledOnce();
  expect(requests[1]!.signal.aborted).toBe(true);
  click('Test this rig');
  unmount();
  expect(requests[2]!.signal.aborted).toBe(true);
});
