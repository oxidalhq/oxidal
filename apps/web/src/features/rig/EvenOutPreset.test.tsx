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
import { afterEach, expect, it, vi } from 'vitest';

import { calibration } from '../../api';
import { useResource } from '../../resourceContext';
import { EvenOutPreset } from './EvenOutPreset';

vi.mock('../../api', () => ({ calibration: vi.fn() }));
vi.mock('../../resourceContext', () => ({ useResource: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it.each(['rig', 'original', 'owned'] as const)(
  'measures only the saved %s reference',
  async (kind) => {
    const preset = { kind, id: 'saved-version' };
    vi.mocked(useResource).mockReturnValue({ preset } as ReturnType<
      typeof useResource
    >);
    vi.mocked(calibration).mockResolvedValue({
      entries: [],
      target_lufs: -25,
      progress: {
        running: false,
        done: 1,
        total: 1,
        current: null,
        error: null,
        failed: [],
        measured: 1,
      },
    });
    render(<EvenOutPreset />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Even out this preset' }),
    );
    await waitFor(() =>
      expect(screen.getByText('Measured 1 of 1')).toBeVisible(),
    );
    expect(calibration).toHaveBeenCalledWith({ run_preset: preset });
  },
);
