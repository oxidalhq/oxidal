// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { render } from '@testing-library/react';
import { expect, it } from 'vitest';

import { formatNote, plainNote, toggleMark } from './note-format';

const html = (text: string) =>
  render(<p>{formatNote(text)}</p>).container.firstElementChild!.innerHTML;

it('draws bold, italic, underline and strike-through', () => {
  expect(html('a **loud** *soft* __key__ ~~old~~ z')).toBe(
    'a <strong>loud</strong> <em>soft</em> <u class="underline-offset-2">key</u> <s>old</s> z',
  );
});

it('leaves stray markers and multiplication alone', () => {
  expect(html('2 * 3 * 4 and ** loose')).toBe('2 * 3 * 4 and ** loose');
});

it('keeps chord lines exactly as typed', () => {
  expect(html('G     D\nWalking down')).toBe('G     D\nWalking down');
});

it('wraps a selection and unwraps it again', () => {
  const on = toggleMark('play loud now', 5, 9, 'bold');
  expect(on).toEqual({ text: 'play **loud** now', start: 7, end: 11 });
  expect(toggleMark(on.text, on.start, on.end, 'bold')).toEqual({
    text: 'play loud now',
    start: 5,
    end: 9,
  });
});

it('reads a note without its markers', () => {
  expect(plainNote('**Bridge:** back off __a notch__ ~~now~~')).toBe(
    'Bridge: back off a notch now',
  );
});
