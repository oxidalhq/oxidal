// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { CSSProperties, ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { tuner as tunerApi, type TunerState } from './api';
import { GlobalTuner } from './GlobalTuner';
vi.mock('./api', () => ({ tuner: vi.fn() }));
const tuner = vi.mocked(tunerApi);
vi.mock('./AdjustmentDialog', () => ({
  AdjustmentDialog: ({
    children,
    onCancel,
    className,
    style,
  }: {
    children: ReactNode;
    onCancel: () => void;
    className?: string;
    style?: CSSProperties;
  }) => (
    <div role="dialog" className={className} style={style}>
      {children}
      <button onClick={onCancel}>Close</button>
    </div>
  ),
}));
const listening = (frequency?: number): TunerState => ({
  available: true,
  enabled: true,
  output_muted: true,
  ...(frequency
    ? { reading: { frequency, confidence: 0.98, level: 0.1 } }
    : {}),
});
beforeEach(() => localStorage.clear());
/** A window of this width, which answers the tuner's own width question. */
function windowWidth(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width >= Number(/min-width: (\d+)px/.exec(query)?.[1] ?? Infinity),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}
const scale = () =>
  screen.getByRole('dialog').style.getPropertyValue('--tuner-scale');
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('starts listening muted under any preset and restores monitoring on close', async () => {
  // The device stays on between polls, however slowly this test runs.
  let on = false;
  vi.mocked(tuner).mockImplementation(async (update) => {
    if (update) on = update.enabled;
    return on
      ? listening(110)
      : { available: true, enabled: false, output_muted: false };
  });
  const onClose = vi.fn();
  render(<GlobalTuner onClose={onClose} />);
  await waitFor(() =>
    expect(tuner).toHaveBeenCalledWith({ enabled: true, output_muted: true }),
  );
  expect(await screen.findByText('In tune')).toBeVisible();
  expect(screen.getByLabelText('Detected note')).toHaveTextContent('A2');
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(tuner).toHaveBeenCalledWith({
    enabled: false,
    output_muted: false,
  });
});

it('shows how far and which way a string is out', async () => {
  // 5 cents flat of A2.
  vi.mocked(tuner).mockResolvedValue(listening(110 * 2 ** (-5 / 1200)));
  render(<GlobalTuner onClose={vi.fn()} />);
  expect(await screen.findByText('−5.0 cents')).toBeVisible();
  expect(screen.getByText('♭ flat')).toHaveAttribute('data-on', 'true');
  expect(screen.getByText('sharp ♯')).toHaveAttribute('data-on', 'false');
  expect(screen.getByRole('meter', { name: 'Tuning cents' })).toHaveAttribute(
    'aria-valuenow',
    '-5',
  );
});

it('lets the player hear the guitar, change the reference and fill the screen', async () => {
  vi.mocked(tuner).mockResolvedValue(listening(440));
  render(<GlobalTuner onClose={vi.fn()} />);
  expect(await screen.findByText('In tune')).toBeVisible();
  fireEvent.click(screen.getByRole('radio', { name: 'Hear sound' }));
  await waitFor(() =>
    expect(tuner).toHaveBeenCalledWith({ enabled: true, output_muted: false }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Raise reference pitch' }),
  );
  expect(await screen.findByText('A4 441')).toBeVisible();
  await waitFor(() => expect(screen.queryByText('In tune')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
  expect(screen.getByRole('dialog')).toHaveClass('h-dvh');
  fireEvent.click(screen.getByRole('button', { name: 'Day look' }));
  expect(localStorage.getItem('oxidal.tuner.look')).toBe('day');
  expect(localStorage.getItem('oxidal.tuner.full')).toBe('1');
});

it('opens the input by itself when nothing plays, stays silent and closes its session', async () => {
  const alone = { ...listening(), standalone: true };
  vi.mocked(tuner).mockImplementation(async (update) =>
    update
      ? alone
      : tuner.mock.calls.some(([sent]) => sent?.enabled)
        ? alone
        : { available: false, enabled: false, output_muted: false },
  );
  const onClose = vi.fn();
  render(<GlobalTuner onClose={onClose} />);
  await waitFor(() =>
    expect(tuner).toHaveBeenCalledWith({ enabled: true, output_muted: true }),
  );
  expect(await screen.findByText('Play one string')).toBeVisible();
  expect(screen.getByText(/opened the input by itself/)).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Hear sound' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(tuner).toHaveBeenCalledWith({ enabled: false });
});

it('says why when the interface cannot be opened', async () => {
  vi.mocked(tuner).mockImplementation(async (update) => {
    if (update)
      throw new Error(
        'The tuner could not open the audio interface: no device',
      );
    return { available: false, enabled: false, output_muted: false };
  });
  render(<GlobalTuner onClose={vi.fn()} />);
  expect(
    await screen.findByText(/could not open the audio interface/),
  ).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Mute' })).toBeDisabled();
});

it('starts the next tuner session with the last confirmed monitoring choice', async () => {
  localStorage.setItem('oxidal.tuner.muted', 'false');
  tuner.mockImplementation(async (update) =>
    update
      ? { ...listening(110), output_muted: update.output_muted ?? false }
      : { available: true, enabled: false, output_muted: true },
  );
  render(<GlobalTuner onClose={vi.fn()} />);
  await waitFor(() =>
    expect(tuner).toHaveBeenCalledWith({ enabled: true, output_muted: false }),
  );
});

it('opens Large on a wide screen and remembers another size', async () => {
  windowWidth(1024);
  tuner.mockResolvedValue(listening(110));
  const view = render(<GlobalTuner onClose={vi.fn()} />);
  expect(await screen.findByText('In tune')).toBeVisible();
  expect(screen.getByRole('radiogroup', { name: 'Tuner size' })).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Large' })).toBeChecked();
  expect(scale()).toBe('1.5');
  fireEvent.click(screen.getByRole('radio', { name: 'Small' }));
  expect(scale()).toBe('1');
  expect(localStorage.getItem('oxidal.tuner.size')).toBe('Small');
  view.unmount();
  render(<GlobalTuner onClose={vi.fn()} />);
  expect(await screen.findByText('In tune')).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Small' })).toBeChecked();
  expect(scale()).toBe('1');
});

it('opens Large when the saved size is not one it knows', async () => {
  windowWidth(1440);
  localStorage.setItem('oxidal.tuner.size', 'Huge');
  tuner.mockResolvedValue(listening(110));
  render(<GlobalTuner onClose={vi.fn()} />);
  expect(await screen.findByText('In tune')).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Large' })).toBeChecked();
});

it('offers no size on a narrow screen', async () => {
  windowWidth(1023);
  localStorage.setItem('oxidal.tuner.size', 'XL');
  tuner.mockResolvedValue(listening(110));
  render(<GlobalTuner onClose={vi.fn()} />);
  expect(await screen.findByText('In tune')).toBeVisible();
  expect(screen.queryByText('Tuner size')).toBeNull();
  expect(screen.getByRole('dialog')).toHaveClass('max-w-2xl');
  expect(scale()).toBe('');
});

it('fills a wide screen without a size choice and brings it back after', async () => {
  windowWidth(1440);
  tuner.mockResolvedValue(listening(110));
  render(<GlobalTuner onClose={vi.fn()} />);
  expect(await screen.findByText('In tune')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
  expect(screen.queryByText('Tuner size')).toBeNull();
  expect(Number(scale())).toBeGreaterThan(1.75);
  fireEvent.click(screen.getByRole('button', { name: 'Smaller' }));
  expect(screen.getByRole('radio', { name: 'Large' })).toBeChecked();
  expect(scale()).toBe('1.5');
});

it('keeps one dial size in full screen on a narrow screen', async () => {
  windowWidth(1023);
  localStorage.setItem('oxidal.tuner.full', '1');
  tuner.mockResolvedValue(listening(110));
  render(<GlobalTuner onClose={vi.fn()} />);
  expect(await screen.findByText('In tune')).toBeVisible();
  expect(screen.getByRole('dialog')).toHaveClass('h-dvh');
  expect(scale()).toBe('');
});
