/**
 * Where a screen point falls among a canvas's notes, in note units (canvas
 * units measured from the chain's IN connector). Reads the notes layer the
 * chain canvas draws, so a menu outside the canvas can place a note.
 */
export function notePoint(
  canvas: Element,
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  const layer = canvas.querySelector<HTMLElement>('[data-slot="canvas-notes"]');
  const scale = Number(layer?.dataset.scale);
  if (!layer || !scale) return null;
  const origin = layer.getBoundingClientRect();
  return {
    x: Math.round((clientX - origin.left) / scale),
    y: Math.round((clientY - origin.top) / scale),
  };
}

/**
 * How much larger than the canvas zoom a note is drawn. Zoomed out, a note
 * keeps a readable size, except in a very short window, where it shrinks
 * with the chain so it never covers it.
 */
export function noteScale(zoom: number, short: boolean): number {
  return short ? 1 : Math.max(1, 0.75 / zoom);
}
