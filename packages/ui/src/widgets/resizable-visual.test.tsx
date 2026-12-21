// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { ResizableVisual } from './resizable-visual';

it('resizes and collapses without resetting the mounted editor', () => {
  render(
    <ResizableVisual>
      <input aria-label="Draft gain" defaultValue="0.5" />
    </ResizableVisual>,
  );
  fireEvent.change(screen.getByLabelText('Draft gain'), {
    target: { value: '0.7' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Expand graph' }));
  expect(
    screen.getByRole('separator', { name: 'Graph height' }),
  ).toHaveAttribute('aria-valuenow', '400');
  fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowDown' });
  expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '424');
  fireEvent.keyDown(screen.getByRole('separator'), { key: 'End' });
  fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowDown' });
  expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '560');
  fireEvent.click(screen.getByRole('button', { name: 'Hide graph' }));
  expect(screen.getByLabelText('Draft gain')).not.toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Show graph' }));
  expect(screen.getByLabelText('Draft gain')).toHaveValue('0.7');
  expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '560');
});
