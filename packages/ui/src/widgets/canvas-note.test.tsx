import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { CanvasNote } from './canvas-note';
import { newNoteId } from './canvas-note.data';

// jsdom has no pointer capture.
HTMLElement.prototype.setPointerCapture = () => {};

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.pointerDrag;
});

const note = {
  id: 'n1',
  tone: 'paper' as const,
  x: 10,
  y: 20,
  text: 'Kick the Echo on the bridge',
};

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
  fireEvent.pointerDown(grip, { pointerId: 1 });
  fireEvent.pointerCancel(grip, { pointerId: 1 });
  expect(document.documentElement.dataset.pointerDrag).toBeUndefined();
});

it('an empty note loaded with a preset does not open for typing', () => {
  render(
    <CanvasNote
      note={{ ...note, id: 'note-1', text: '' }}
      scale={1}
      editable
      onChange={() => {}}
      onRemove={() => {}}
    />,
  );
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('a new note opens for typing and is dropped if left empty', () => {
  const onRemove = vi.fn();
  render(
    <CanvasNote
      note={{ ...note, id: newNoteId(), text: '' }}
      scale={1}
      editable
      onChange={() => {}}
      onRemove={onRemove}
    />,
  );
  const field = screen.getByRole('textbox');
  expect(field).toHaveFocus();
  fireEvent.blur(field, { relatedTarget: document.body });
  expect(onRemove).toHaveBeenCalled();
});

it('moves from anywhere on its header, but not from the note menu', () => {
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
  const header = screen.getByText('Note').parentElement!;
  expect(header).toHaveClass('cursor-grab');
  fireEvent.pointerDown(screen.getByText('Note'), {
    pointerId: 1,
    clientX: 0,
    clientY: 0,
  });
  fireEvent.pointerMove(header, { pointerId: 1, clientX: 20, clientY: 5 });
  fireEvent.pointerUp(header, { pointerId: 1 });
  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({ x: 30, y: 25 }),
  );
  onChange.mockClear();
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Note options' }), {
    pointerId: 2,
  });
  expect(document.documentElement.dataset.pointerDrag).toBeUndefined();
  // The note itself shows an arrow, not the canvas's hand.
  expect(document.querySelector('[data-slot="canvas-note"]')).toHaveClass(
    'cursor-default',
  );
});
