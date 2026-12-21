// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { Workspace } from './workspace';

afterEach(cleanup);

const sections = [
  { id: 'audio', label: 'Audio' },
  { id: 'display', label: 'Display' },
];

it('starts a newly chosen section at the top of its scroller', () => {
  const view = (current: string) => (
    <div data-testid="scroller" style={{ overflowY: 'auto', height: 100 }}>
      <Workspace
        label="Settings"
        sections={sections}
        current={current}
        onSelect={() => {}}
      >
        <p>{current}</p>
      </Workspace>
    </div>
  );
  const { getByTestId, rerender } = render(view('audio'));
  const scroller = getByTestId('scroller');
  Object.defineProperty(scroller, 'scrollHeight', { value: 900 });
  Object.defineProperty(scroller, 'clientHeight', { value: 100 });
  scroller.scrollTop = 400;
  rerender(view('audio'));
  expect(scroller.scrollTop).toBe(400);
  rerender(view('display'));
  expect(scroller.scrollTop).toBe(0);
});
