// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cn } from '../lib/cn';

/** The ø from the Oxidal logo, in the colour of the text around it. */
export function OxidalMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 256 256"
      aria-hidden="true"
      className={cn('size-3.5 shrink-0', className)}
    >
      <g fill="currentColor">
        <path
          fillRule="evenodd"
          d="M128 5C57 5 3 57 3 122s54 118 125 118 125-53 125-118S199 5 128 5Zm0 32c52 0 91 37 91 85s-39 86-91 86-91-38-91-86 39-85 91-85Z"
        />
        <path d="M10 240h34L244 5h-34L10 240Z" />
      </g>
    </svg>
  );
}
