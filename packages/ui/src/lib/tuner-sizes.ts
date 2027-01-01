// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { CSSProperties } from 'react';

/**
 * How large the tuner opens on a wide screen, in percent of its size on a
 * phone or tablet.
 * @see docs/audio.md#tuner
 */
export const tunerSizes = { Small: 100, Medium: 125, Large: 150, XL: 175 };
export type TunerSize = keyof typeof tunerSizes;

/** Narrower windows keep one size, in the dialog and in full screen. */
export const TUNER_SIZE_WINDOW = '(min-width: 1024px)';

/** The saved choice, or Large when there is none or it is not a known size. */
export function savedTunerSize(saved: string | null): TunerSize {
  return saved !== null && Object.hasOwn(tunerSizes, saved)
    ? (saved as TunerSize)
    : 'Large';
}

/** `TunerFace` and the dialog around it grow by this much. */
export function tunerSizeStyle(size: TunerSize) {
  return { '--tuner-scale': tunerSizes[size] / 100 } as CSSProperties;
}

/**
 * Full screen on a wide screen. The dial asks for more than any window has and
 * gives up what does not fit, so it fills the height; `--tuner-room` lets the
 * text beside it grow past the largest size in the same window.
 */
export const tunerFullScreenStyle = {
  '--tuner-scale': 8,
  '--tuner-room': 1.2,
} as CSSProperties;

/**
 * Classes for the tuner dialog. `content` and `face` are for a wide screen: when the window is too low for the
 * chosen size the dial gives up height first, so the controls stay in view.
 */
export const tunerSizeClasses = {
  dialog: 'max-w-[calc(42rem*var(--tuner-scale))]',
  content: 'min-h-0',
  face: 'min-h-64',
  fullScreen:
    'top-0! left-0 h-dvh max-h-none! w-screen max-w-none translate-none rounded-none border-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]',
  fullScreenNight:
    'bg-[var(--tuner-surface)] text-foreground [--background:var(--tuner-surface)] [--card:var(--tuner-surface)] [--card-foreground:var(--tuner-foreground)] [--foreground:var(--tuner-foreground)] [--input:var(--tuner-amber)] [--muted-foreground:var(--tuner-foreground)] [--muted:var(--tuner-surface)] [--raised:var(--tuner-surface)]',
};
