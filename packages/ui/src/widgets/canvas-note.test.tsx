import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { CanvasNote } from './canvas-note';

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.pointerDrag;
});

const note = { id: 'n1', x: 10, y: 20, text: 'Kick the Echo on the bridge' };

it.each([
  ['Drag to move', 'grabbing'],
  ['Drag to resize', 'nwse-resize'],
])('%s holds the %s cursor until the pointer is released', (title, cursor) => {
  const onChange = vi.fn();
  render(
    <CanvasNote
      note={note}
      scale={1}
      editable
      onChange={onChange}
      onRemove={() => {}}
    />,
  );
  const grip = screen.getByTitle(title);
  grip.setPointerCapture = () => {};
  fireEvent.pointerDown(grip, { pointerId: 1, clientX: 0, clientY: 0 });
  expect(document.documentElement.dataset.pointerDrag).toBe(cursor);
  fireEvent.pointerMove(grip, { pointerId: 1, clientX: 30, clientY: 10 });
  expect(onChange).toHaveBeenCalled();
  fireEvent.pointerUp(grip, { pointerId: 1 });
  expect(document.documentElement.dataset.pointerDrag).toBeUndefined();
});

it('a cancelled drag also restores the cursor', () => {
  render(
    <CanvasNote
      note={note}
      scale={1}
      editable
      onChange={() => {}}
      onRemove={() => {}}
    />,
  );
  const grip = screen.getByTitle('Drag to move');
  grip.setPointerCapture = () => {};
  fireEvent.pointerDown(grip, { pointerId: 1 });
  fireEvent.pointerCancel(grip, { pointerId: 1 });
  expect(document.documentElement.dataset.pointerDrag).toBeUndefined();
});
