// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { calibration, type CalibrationState } from './api';
import { BankLevels } from './BankLevels';

vi.mock('./api', () => ({ calibration: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const readings: CalibrationState = {
  progress: { running: false, measured: 3, total: 3, done: 3 },
  entries: [
    {
      key: 'quiet',
      name: 'Blues · Soft',
      lufs: -24,
      offset_db: -1,
      verified_rig: { revision: 'blues', scene: 'soft', opening: true },
    },
    {
      key: 'solo',
      name: 'Blues · Lead',
      lufs: -22,
      offset_db: -1.5,
      verified_rig: { revision: 'blues', scene: 'lead', opening: false },
    },
    {
      key: 'flat',
      name: 'Clean',
      lufs: -28,
      offset_db: 3,
      verified_rig: { revision: 'clean', scene: null, opening: true },
    },
    { key: 'unknown', name: 'Old reading', lufs: -14, offset_db: 1 },
    {
      key: 'other',
      name: 'Old revision',
      lufs: -25,
      offset_db: 0,
      verified_rig: { revision: 'retired', scene: null, opening: true },
    },
  ],
};
function open() {
  fireEvent.click(screen.getByRole('button', { name: 'Preview bank levels' }));
}
it('loads verified saved readings only on demand and compares the selected opening scenes without writing', async () => {
  vi.mocked(calibration).mockResolvedValue(readings);
  render(
    <BankLevels
      entries={[
        { revision: 'blues', name: 'Blues', scene: 'lead' },
        { revision: 'clean', name: 'Clean' },
        { revision: 'changed', name: 'Acoustic' },
      ]}
    />,
  );
  expect(calibration).not.toHaveBeenCalled();
  open();
  expect(await screen.findByText(/1.5 dB louder/)).toBeVisible();
  expect(screen.getByText(/No current measurement for Acoustic/)).toBeVisible();
  expect(screen.queryByText('Blues · Soft')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'All measured scenes' }));
  expect(screen.getByRole('option', { name: 'Blues · Soft' })).toBeVisible();
  expect(screen.queryByText(/Old reading|Old revision/)).toBeNull();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'solo' } });
  expect(screen.getAllByText(/1.5 dB quieter/)).toHaveLength(2);
  expect(calibration).toHaveBeenCalledExactlyOnceWith(
    undefined,
    expect.any(AbortSignal),
  );
});

it('excludes changing measurements and respects the confirmed opening scene after refresh', async () => {
  vi.mocked(calibration)
    .mockResolvedValueOnce({
      ...readings,
      progress: { ...readings.progress, running: true },
    })
    .mockResolvedValue(readings);
  render(<BankLevels entries={[{ revision: 'blues', name: 'Blues' }]} />);
  open();
  expect(await screen.findByText(/Even out is measuring/)).toBeVisible();
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh levels' }));
  expect(
    await screen.findByRole('option', { name: 'Blues · Soft' }),
  ).toBeVisible();
  expect(screen.queryByText('Blues · Lead')).toBeNull();
  expect(calibration).toHaveBeenCalledTimes(2);
});

it('keeps bank levels unavailable on older software with no calibration', async () => {
  vi.mocked(calibration).mockResolvedValue(null);
  render(<BankLevels entries={[{ revision: 'amp', name: 'Amp' }]} />);
  open();
  expect(await screen.findByText(/Saved levels unavailable/)).toBeVisible();
  expect(screen.queryByRole('combobox')).toBeNull();
});
