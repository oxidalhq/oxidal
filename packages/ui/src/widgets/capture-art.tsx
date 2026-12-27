// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { GlyphKey } from '../lib/block-glyphs';
import { capturePicture } from '../lib/capture-picture';
import { cn } from '../lib/cn';

/**
 * Plain, unbranded gear for a capture that has no photo, such as a NAM bought
 * outside TONE3000. `scripts/effect-art.mjs` draws the images.
 */
export function CaptureArt({
  glyph,
  square,
  className,
}: {
  glyph?: GlyphKey;
  /** Cropped for the settings panel. Otherwise it fills a block on the Rig. */
  square?: boolean;
  className?: string;
}) {
  const picture = capturePicture(glyph);
  return (
    <span
      aria-hidden="true"
      data-art={'capture-' + picture}
      className={cn('relative block overflow-hidden bg-[#2a2723]', className)}
    >
      <img
        src={`/brand/effects/capture-${picture}${square ? '-square' : ''}.webp`}
        alt=""
        draggable={false}
        // Small files: paint them with the block, not a moment later.
        decoding="sync"
        className="size-full object-cover object-top"
      />
    </span>
  );
}
