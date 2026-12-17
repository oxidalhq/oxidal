import { expect, it } from 'vitest';

import { noteScale } from './note-space';

it('keeps notes readable when zoomed out, except in a very short window', () => {
  expect(noteScale(1, false)).toBe(1);
  expect(noteScale(0.3, false)).toBeCloseTo(2.5);
  expect(noteScale(0.3, true)).toBe(1);
});
