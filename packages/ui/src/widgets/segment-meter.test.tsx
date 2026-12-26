// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { SegmentMeter } from './segment-meter';

afterEach(cleanup);

it('shows the level, silence, a clip and a missing reading differently', () => {
  const { rerender } = render(<SegmentMeter label="In" value={-12} />);
  expect(screen.getByRole('meter', { name: 'In' })).toBeInTheDocument();
  expect(screen.getByText('−12.0')).toBeVisible();
  rerender(<SegmentMeter label="In" value={-60} />);
  expect(screen.getByText('−∞')).toBeVisible();
  rerender(<SegmentMeter label="In" value={0} />);
  expect(screen.getByText('Clip')).toBeVisible();
  rerender(<SegmentMeter label="In" value={undefined} />);
  expect(screen.getByText('—')).toBeVisible();
});
