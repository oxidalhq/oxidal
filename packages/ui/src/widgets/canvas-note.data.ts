/** The paper colours a note can take; quiet enough to sit beside the chain. */
export const NOTE_TONES = ['paper', 'sage', 'rose', 'sky'] as const;
export type NoteTone = (typeof NOTE_TONES)[number];

/** Width of a note on the canvas, in canvas units. */
export const NOTE_WIDTH = 200;
