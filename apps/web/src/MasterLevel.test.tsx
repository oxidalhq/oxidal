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
import { afterEach, expect, it, vi } from 'vitest';

import { unitLevels } from './api';
import { formatLevel, levelToPosition, positionToLevel } from './levelTaper';
const monitor = vi.hoisted(() => ({ reading: vi.fn() }));
vi.mock('./monitorFeed', () => ({
  useMonitorReadings: monitor.reading,
  refreshMonitorFeed: vi.fn(),
}));
vi.unmock('./MasterLevel');
vi.mock('./api', () => ({ unitLevels: vi.fn() }));
const { MasterLevel, MasterSteps, OutputModeControl } =
  await import('./MasterLevel');

afterEach(() => {
  cleanup();
  vi.mocked(unitLevels).mockReset();
});

it('maps the fader so the playing range gets most of the travel', () => {
  expect(levelToPosition(-60)).toBe(0);
  expect(levelToPosition(-30)).toBe(0.25);
  expect(levelToPosition(12)).toBe(1);
  expect(positionToLevel(levelToPosition(0))).toBe(0);
  expect(positionToLevel(levelToPosition(-6.5))).toBe(-6.5);
  expect(formatLevel(-60)).toBe('Off');
  expect(formatLevel(3)).toBe('+3.0 dB');
  expect(formatLevel(-6)).toBe('−6.0 dB');
});

it('shows the unit level and sends only the newest value while one is in flight', async () => {
  let release: () => void = () => {};
  vi.mocked(unitLevels).mockImplementation(async (update) => {
    if (!update) return { input_trim_db: 0, output_level_db: -6, mono: false };
    if (update.output_level_db === -5)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    return update;
  });
  render(<MasterLevel />);
  const fader = await screen.findByRole('slider', { name: 'Level' });
  await act(async () => {});
  expect(screen.getByText('−6.0 dB')).toBeVisible();
  fireEvent.keyDown(fader, { key: 'ArrowUp' });
  fireEvent.keyDown(fader, { key: 'ArrowUp' });
  fireEvent.keyDown(fader, { key: 'ArrowUp' });
  expect(screen.getByText('−3.0 dB')).toBeVisible();
  await act(async () => release());
  const sent = vi
    .mocked(unitLevels)
    .mock.calls.map(([update]) => update?.output_level_db)
    .filter((v) => v != null);
  expect(sent).toEqual([-5, -3]);
});

it('hides itself on a daemon without unit levels', async () => {
  vi.mocked(unitLevels).mockResolvedValue(null);
  const view = render(<MasterLevel />);
  await act(async () => {});
  expect(view.container).toBeEmptyDOMElement();
});

it('switches mono output without touching the level', async () => {
  vi.mocked(unitLevels).mockImplementation(
    async (update) =>
      update ?? { input_trim_db: 0, output_level_db: -6, mono: false },
  );
  render(<MasterLevel />);
  const mono = await screen.findByRole('button', { name: 'Mono' });
  await act(async () => {});
  fireEvent.click(mono);
  await act(async () => {});
  expect(mono).toHaveAttribute('aria-pressed', 'true');
  expect(vi.mocked(unitLevels)).toHaveBeenLastCalledWith({
    input_trim_db: 0,
    output_level_db: -6,
    mono: true,
  });
});

it('follows a confirmed master move from the worker', async () => {
  vi.mocked(unitLevels).mockResolvedValue({
    input_trim_db: 0,
    output_level_db: 0,
    mono: false,
  });
  render(<MasterLevel />);
  await screen.findByRole('slider');
  await act(async () => {
    monitor.reading.mock.lastCall?.[1]({
      disconnected: false,
      snapshot: {
        audio: {
          monitoring: {
            levels: { input_trim_db: 4, output_level_db: -30, mono: true },
          },
        },
      },
    });
  });
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '250');
  expect(screen.getByRole('slider')).toHaveAttribute(
    'aria-valuetext',
    '−30.0 dB',
  );
});

it('counts quick steps from the new level, not from a reading taken before them', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    vi.mocked(unitLevels).mockImplementation(
      async (update) =>
        update ?? { input_trim_db: 0, output_level_db: 9, mono: false },
    );
    const reading = (output_level_db: number) =>
      act(async () => {
        monitor.reading.mock.lastCall?.[1]({
          disconnected: false,
          snapshot: {
            audio: {
              monitoring: {
                levels: { input_trim_db: 0, output_level_db, mono: false },
              },
            },
          },
        });
      });
    render(<MasterSteps />);
    await screen.findByText('+9.0 dB');
    const down = screen.getByRole('button', { name: 'Turn down 1 dB' });
    await act(async () => fireEvent.click(down));
    await reading(9);
    await act(async () => fireEvent.click(down));
    await act(async () => fireEvent.click(down));
    expect(screen.getByText('+6.0 dB')).toBeVisible();
    // Another screen's change still shows once this one has settled.
    await act(() => vi.advanceTimersByTimeAsync(3000));
    await reading(2);
    expect(screen.getByText('+2.0 dB')).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

it('switches telemetry output both ways with fresh levels and waits for each worker report', async () => {
  let current = { input_trim_db: 4, output_level_db: -6, mono: false };
  vi.mocked(unitLevels).mockImplementation(async (change) => {
    if (change) current = { ...current, ...change };
    return current;
  });
  const picker = (mode: 'Stereo' | 'Summed mono') => (
    <OutputModeControl mode={mode} locked={false} />
  );
  const view = render(picker('Stereo'));
  const mono = screen.getByRole('button', { name: 'Mono' });
  const stereo = screen.getByRole('button', { name: 'Stereo' });
  await act(async () => fireEvent.click(mono));
  expect(current).toEqual({
    input_trim_db: 4,
    output_level_db: -6,
    mono: true,
  });
  expect(stereo).toHaveAttribute('aria-pressed', 'true');
  view.rerender(picker('Summed mono'));
  expect(mono).toHaveAttribute('aria-pressed', 'true');
  current.output_level_db = -14;
  await act(async () => fireEvent.click(stereo));
  expect(current).toEqual({
    input_trim_db: 4,
    output_level_db: -14,
    mono: false,
  });
  view.rerender(picker('Stereo'));
  expect(stereo).toHaveAttribute('aria-pressed', 'true');
});
it('leaves telemetry unchanged when locked, unavailable or refused', async () => {
  const view = render(<OutputModeControl mode="Mono" locked={false} />);
  const mono = screen.getByRole('button', { name: 'Mono' });
  const stereo = screen.getByRole('button', { name: 'Stereo' });
  expect(stereo).toBeDisabled();
  view.rerender(<OutputModeControl mode="Unknown" locked={false} />);
  expect(mono).toBeDisabled();
  view.rerender(<OutputModeControl mode="Stereo" locked={true} />);
  expect(mono).toBeDisabled();
  fireEvent.click(mono);
  expect(unitLevels).not.toHaveBeenCalled();
  view.rerender(<OutputModeControl mode="Stereo" locked={false} />);
  vi.mocked(unitLevels)
    .mockResolvedValueOnce({
      input_trim_db: 1,
      output_level_db: -4,
      mono: false,
    })
    .mockRejectedValueOnce(new Error('Protect is on.'));
  await act(async () => fireEvent.click(mono));
  expect(screen.getByRole('alert')).toBeVisible();
  expect(stereo).toHaveAttribute('aria-pressed', 'true');
});
