/** The paper colours a note can take; quiet enough to sit beside the chain. */
export const NOTE_TONES = ['paper', 'sage', 'rose', 'sky'] as const;
export type NoteTone = (typeof NOTE_TONES)[number];

/** Width of a note on the canvas, in canvas units. */
export const NOTE_WIDTH = 200;

/** Room for a song's lyrics with chords; keeps a preset quick to load. */
export const NOTE_MAX_CHARS = 20000;

/** How many notes one preset keeps. */
export const NOTES_PER_PRESET = 100;
