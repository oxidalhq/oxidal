// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { EffectKnobs } from './effect-knobs';

afterEach(cleanup);

const control = (id: string, value: number, max: number, unit: string) => ({
  id,
  label: id,
  value,
  min: id === 'time' ? 20 : 0,
  max,
  unit,
});
const echo = (time: number) => [
  control('time', time, 4000, 'ms'),
  control('feedback', 50, 110, '%'),
  control('mix', 40, 100, '%'),
];
const lefts = () => screen.getAllByTestId('echo').map((e) => e.style.left);

it('draws each echo at its real time', () => {
  const props = { name: 'Echo', role: 'delay', on: true, onChange: vi.fn() };
  const { rerender } = render(<EffectKnobs {...props} controls={echo(500)} />);
  expect(lefts().slice(0, 3)).toEqual(['25%', '50%', '75%']);
  rerender(<EffectKnobs {...props} controls={echo(1000)} />);
  expect(lefts()).toEqual(['50%', '100%']);
  rerender(<EffectKnobs {...props} on={false} controls={echo(1000)} />);
  expect(screen.queryByTestId('echo')).toBeNull();
});

it('goes back to the saved value, not the value it opened with', () => {
  const onChange = vi.fn();
  render(
    <EffectKnobs
      name="Echo"
      role="delay"
      on
      controls={echo(500)}
      saved={{ time: 375 }}
      onChange={onChange}
    />,
  );
  fireEvent.pointerDown(screen.getByRole('slider', { name: 'Echo time' }), {
    altKey: true,
    button: 0,
  });
  expect(onChange).toHaveBeenCalledWith('time', 375);
});

it('draws a gate only when it knows the level reaching it', () => {
  const props = {
    name: 'Gate',
    role: 'gate',
    on: true,
    controls: [{ ...control('threshold', -40, 0, 'dB'), min: -80 }],
    onChange: vi.fn(),
  };
  const { rerender } = render(<EffectKnobs {...props} />);
  expect(screen.queryByRole('img')).toBeNull();
  rerender(<EffectKnobs {...props} input={{ level: -20 }} />);
  expect(screen.getByRole('img', { name: 'Gate open' })).toBeVisible();
});
