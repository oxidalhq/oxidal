// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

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

/** A note's width when it has none of its own. */
export const NOTE_WIDTH = 200;

type Box = { x: number; y: number; w: number; h: number };
/** A note's drawn height when it has no height of its own. */
const NOTE_HEIGHT = 96;

/**
 * The chain's bounds widened to every note, so Fit rig brings all of them
 * into view. Notes sit at `origin` (the IN cap) plus their own place.
 */
export function withNotes(
  chain: Box,
  notes:
    readonly { x: number; y: number; w?: number; h?: number }[] | undefined,
  origin: { x: number; y: number },
  width: number,
): Box {
  if (!notes?.length) return chain;
  let left = chain.x,
    top = chain.y,
    right = chain.x + chain.w,
    bottom = chain.y + chain.h;
  for (const n of notes) {
    const x = origin.x + n.x,
      y = origin.y + n.y;
    left = Math.min(left, x - 24);
    top = Math.min(top, y - 24);
    right = Math.max(right, x + (n.w ?? width) + 24);
    bottom = Math.max(bottom, y + (n.h ?? NOTE_HEIGHT) + 24);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}
