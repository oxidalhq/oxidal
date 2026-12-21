// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { Button } from '@oxidal/design-system/components/button';

it('supports keyboard activation and native disabled behavior', async () => {
  const click = vi.fn();
  const user = userEvent.setup();
  const { rerender } = render(<Button onClick={click}>Save mapping</Button>);
  await user.tab();
  expect(screen.getByRole('button')).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(click).toHaveBeenCalledTimes(1);
  rerender(
    <Button disabled onClick={click}>
      Save mapping
    </Button>,
  );
  await user.click(screen.getByRole('button'));
  expect(click).toHaveBeenCalledTimes(1);
});
