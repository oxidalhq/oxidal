// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { RigPerformance } from './rig-performance';

afterEach(cleanup);
function setup(blocked?: string) {
  const apply = vi.fn();
  const close = vi.fn();
  const initial = {
    enabled: true,
    target_frames: 64,
    nam_size: 0,
    oversampling: 2,
    instances: { tone: { blocks: { amp: 1 } } },
  };
  render(
    <RigPerformance
      initial={initial}
      defaults={{
        nam_size: 1,
        multi_core: true,
        parameters: { osEnabled: 1, osFactor: 0.5 },
      }}
      close={close}
      apply={apply}
      audio={vi.fn()}
      blocked={blocked}
      instances={[
        {
          id: 'tone',
          name: 'Rig',
          rate: '4×',
          blocks: [{ id: 'amp', name: 'Lead', size: 1 }],
        },
      ]}
      stream={{ sample_rate: 48000, period_frames: 128, periods: 4 }}
    />,
  );
  return { apply, close, initial };
}
it('keeps overrides for later and leaves the active stream alone', () => {
  const { apply, initial } = setup();
  expect(screen.getByText(/128 frames × 4/)).toBeVisible();
  expect(screen.getByText(/The target is a reminder/)).toBeVisible();
  const save = screen.getByRole('button', { name: 'Apply to rig' });
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole('switch'));
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(save);
  expect(apply).toHaveBeenCalledWith({ ...initial, enabled: false });
});
it('copies device settings once, keeping explicit block choices and the target', () => {
  const { apply, initial } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Copy defaults to rig' }));
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Apply to rig' }));
  expect(apply).toHaveBeenCalledWith({
    ...initial,
    nam_size: 1,
    oversampling: 4,
  });
});
it('clears the processing choices without forgetting the buffer target', () => {
  const { apply } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Clear overrides' }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply to rig' }));
  expect(apply).toHaveBeenCalledWith({ enabled: false, target_frames: 64 });
});
it('protects a busy rig and cancels without changing the working copy', () => {
  const { apply, close } = setup('Start audio first.');
  fireEvent.click(screen.getByRole('button', { name: 'Clear overrides' }));
  expect(screen.getByRole('button', { name: 'Apply to rig' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(close).toHaveBeenCalledOnce();
  expect(apply).not.toHaveBeenCalled();
});
