// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ScenePads } from './ScenePads';

afterEach(cleanup);
const scenes = [
  { id: 'a', name: 'Clean' },
  { id: 'b', name: 'Crunch' },
  { id: 'c', name: 'Lead' },
];

it('selects scenes by pad and by number key, never the one already sounding', () => {
  const onSelect = vi.fn();
  render(
    <ScenePads
      scenes={scenes}
      active="a"
      fading={false}
      disabled={false}
      onSelect={onSelect}
    />,
  );
  expect(
    screen.getByRole('button', { name: 'Scene 1: Clean' }),
  ).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Scene 3: Lead' }));
  expect(onSelect).toHaveBeenLastCalledWith('c');
  fireEvent.keyDown(window, { key: '2' });
  expect(onSelect).toHaveBeenLastCalledWith('b');
  onSelect.mockClear();
  fireEvent.keyDown(window, { key: '1' });
  fireEvent.keyDown(window, { key: '7' });
  fireEvent.keyDown(window, { key: '2', ctrlKey: true });
  expect(onSelect).not.toHaveBeenCalled();
});

it('ignores number keys while typing or while disabled', () => {
  const onSelect = vi.fn();
  const view = render(
    <>
      <input aria-label="Name" />
      <ScenePads
        scenes={scenes}
        active="a"
        fading
        disabled={false}
        onSelect={onSelect}
      />
    </>,
  );
  fireEvent.keyDown(screen.getByLabelText('Name'), { key: '2' });
  expect(onSelect).not.toHaveBeenCalled();
  expect(screen.getByText('fading…')).toBeVisible();
  view.rerender(
    <ScenePads
      scenes={scenes}
      active="a"
      fading={false}
      disabled
      onSelect={onSelect}
    />,
  );
  fireEvent.keyDown(window, { key: '2' });
  expect(onSelect).not.toHaveBeenCalled();
});

it('shows a fading change on the tabs without a word that takes their room', () => {
  const view = (fading: boolean) => (
    <ScenePads
      compact
      wrap
      scenes={scenes}
      active="b"
      fading={fading}
      disabled={false}
      onSelect={vi.fn()}
    />
  );
  const { container, rerender } = render(view(false));
  const still = container.textContent;
  rerender(view(true));
  expect(container).toHaveTextContent(still!);
  expect(container.textContent).toBe(still);
  expect(screen.getByRole('group', { name: 'Scenes' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(screen.getByRole('button', { name: 'Scene 2: Crunch' })).toHaveClass(
    'animate-pulse',
  );
});

it('reapplies the last named scene by touch or keyboard after a manual stomp change', () => {
  const onSelect = vi.fn();
  render(
    <ScenePads
      scenes={scenes}
      active="a"
      canRecallActive
      disabled={false}
      fading={false}
      onSelect={onSelect}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Scene 1: Clean' }));
  fireEvent.keyDown(window, { key: '1' });
  expect(onSelect.mock.calls).toEqual([['a'], ['a']]);
});
