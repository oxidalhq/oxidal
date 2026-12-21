// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { calibration, calibrationCoverage, type CalibrationState } from './api';
import { EvenOut } from './EvenOut';
vi.mock('./api', () => ({
  calibration: vi.fn(),
  calibrationCoverage: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const idle: CalibrationState = {
  target_lufs: -20,
  entries: [
    { key: 'a', name: 'Bogner Fullstack', lufs: -14, offset_db: -6 },
    { key: 'b', name: 'Dumble Spread', lufs: -26, offset_db: 6 },
  ],
  progress: { running: false, done: 0, total: 0, measured: 0 },
};

beforeEach(() => {
  vi.mocked(calibrationCoverage).mockResolvedValue({
    total: 2,
    measured: 2,
    stale: 0,
    unmeasured: 0,
  });
});

it('summarises the evened-out level, runs, and lists each offset', async () => {
  let current = idle;
  vi.mocked(calibration).mockImplementation(async (action) => {
    if (action === 'run')
      current = {
        ...idle,
        progress: {
          running: true,
          done: 1,
          total: 3,
          measured: 1,
          current: 'Heavy',
        },
      };
    return current;
  });
  render(<EvenOut connected />);
  await act(async () => {});
  expect(
    screen.getByText(/2 measurements across 2 presets at -20\.0 LUFS/),
  ).toBeInTheDocument();
  expect(screen.getByText('Loudest to quietest: 0.0 dB')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Show each sound (2)' }));
  const levels = within(screen.getByRole('table', { name: 'Measured levels' }));
  expect(
    levels.getByRole('row', { name: /Bogner Fullstack/ }),
  ).toHaveTextContent('−6.0 dB');
  expect(levels.getByRole('row', { name: /Dumble Spread/ })).toHaveTextContent(
    '+6.0 dB',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Even out all' }));
  await act(async () => {});
  expect(calibration).toHaveBeenCalledWith('run');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Measuring in the background: 2 of 3: Heavy…',
  );
  expect(screen.getByRole('progressbar')).toHaveAttribute(
    'aria-valuetext',
    '1 of 3',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Stop measuring' }));
  expect(calibration).toHaveBeenLastCalledWith('cancel');
});

it('hides itself on a daemon without calibration', async () => {
  vi.mocked(calibration).mockResolvedValue(null);
  const view = render(<EvenOut connected />);
  await act(async () => {});
  expect(view.container).toBeEmptyDOMElement();
});

it('does not claim newly built or changed sounds are already even', async () => {
  vi.mocked(calibration).mockResolvedValue(idle);
  vi.mocked(calibrationCoverage).mockResolvedValue({
    total: 5,
    measured: 2,
    stale: 1,
    unmeasured: 2,
  });
  render(<EvenOut connected />);
  await act(async () => {});
  expect(
    screen.getByText(/3 new or changed sounds need Even Out/),
  ).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Even out 3 new or changed' }),
  ).toBeVisible();
});

it('enables measuring again immediately after resetting a fully measured library', async () => {
  let current = idle;
  vi.mocked(calibration).mockImplementation(async (action) => {
    if (action === 'reset') {
      current = { ...idle, entries: [], target_lufs: null };
      vi.mocked(calibrationCoverage).mockResolvedValue({
        total: 2,
        measured: 0,
        stale: 0,
        unmeasured: 2,
      });
    }
    return current;
  });
  render(<EvenOut connected />);
  fireEvent.click(await screen.findByRole('button', { name: 'Reset' }));
  expect(
    await screen.findByRole('button', { name: 'Even out 2 new or changed' }),
  ).toBeEnabled();
});
