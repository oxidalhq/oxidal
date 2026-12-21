// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { Meter } from './meter';

afterEach(cleanup);

it('reports quiet channel peaks below the visual floor without treating a missing channel as silence', () => {
  const { rerender } = render(
    <Meter label="Input" unit="dBFS" value={-95.7} />,
  );
  const meter = screen.getByRole('meter', { name: 'Input' });
  expect(meter).toHaveTextContent('−95.7 dBFS');
  expect(meter).toHaveAttribute('aria-valuenow', '-95.7');
  rerender(<Meter label="Input" unit="dBFS" value={-120} />);
  expect(meter).toHaveAttribute('aria-valuetext', '−120.0 dBFS');
  rerender(<Meter label="Input" unit="dBFS" value={null} />);
  expect(meter).toHaveAttribute('aria-valuetext', '—');
});

it('retains the floor of the standard bar readout', () => {
  render(<Meter label="Level" value={-90} />);
  expect(screen.getByRole('meter')).toHaveTextContent('−∞ dB');
});
