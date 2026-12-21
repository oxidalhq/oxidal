// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { FocusPanel } from './FocusPanel';

afterEach(cleanup);

function docked() {
  const place = vi.fn();
  const { container } = render(
    <FocusPanel
      label="Scenes"
      phone={false}
      open
      pinned={false}
      locked={false}
      placement="right"
      place={place}
      index={0}
      count={1}
      onClose={vi.fn()}
      onFold={vi.fn()}
    >
      Scene pads
    </FocusPanel>,
  );
  const panel = screen.getByRole('region', { name: 'Scenes editor' });
  const grip = screen.getByTitle('Drag controls');
  Object.defineProperty(panel, 'offsetParent', { value: container });
  vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(24, 64, 1200, 660),
  );
  vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(704, 483, 392, 165),
  );
  fireEvent.pointerDown(grip, {
    pointerId: 1,
    button: 0,
    clientX: 728,
    clientY: 505,
  });
  return { place, grip, panel };
}

it('keeps the grab point and width of a short side panel through release', () => {
  const { place, grip, panel } = docked();
  fireEvent.pointerMove(grip, { pointerId: 1, clientX: 710, clientY: 485 });
  expect(panel).toHaveAttribute('data-place', 'free');
  expect(panel.style.width).toBe('392px');
  expect(panel.style.getPropertyValue('--panel-height')).toBe('165px');
  fireEvent.pointerUp(grip, { pointerId: 1, clientX: 710, clientY: 485 });
  expect(place).toHaveBeenCalledWith(
    expect.objectContaining({ x: 662, y: 399, width: 392 }),
  );
});

it('ignores other fingers and restores the dock when pointer capture is lost', () => {
  const { place, grip, panel } = docked();
  fireEvent.pointerMove(grip, { pointerId: 2, clientX: 800, clientY: 600 });
  expect(panel).toHaveAttribute('data-place', 'right');
  fireEvent.pointerMove(grip, { pointerId: 1, clientX: 680, clientY: 468 });
  fireEvent.lostPointerCapture(grip, { pointerId: 1 });
  expect(panel).toHaveAttribute('data-place', 'right');
  expect(place).not.toHaveBeenCalled();
});
