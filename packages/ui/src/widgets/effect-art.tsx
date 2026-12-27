// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type GlyphKey, glyphs } from '../lib/block-glyphs';
import { cn } from '../lib/cn';
import type { OxidalEffectId } from '../lib/oxidal-art';

type Props = {
  /** One of Oxidal's own effects. */
  effect?: OxidalEffectId;
  /** Another plug-in's symbol, stamped on the LV2 pedal. */
  glyph?: GlyphKey;
  /** Cropped for the settings panel. Otherwise it fills a block on the Rig. */
  square?: boolean;
  className?: string;
};

/**
 * The picture of an effect that has no photo: each of Oxidal's own has
 * a pedal, and other plug-ins share one. No picture copies a real product. `scripts/effect-art.mjs` draws the images.
 */
export function EffectArt({ effect, glyph, square, className }: Props) {
  return (
    <span
      aria-hidden="true"
      data-art={effect ?? 'lv2'}
      className={cn('relative block overflow-hidden bg-[#2a2723]', className)}
    >
      <img
        src={`/brand/effects/${effect ?? 'lv2'}${square ? '-square' : ''}.webp`}
        alt=""
        draggable={false}
        // Small files: paint them with the block, not a moment later.
        decoding="sync"
        className="size-full object-cover object-top"
      />
      {!effect && glyph && (
        <svg
          viewBox={square ? '32 -25 160 160' : '-18 -3 260 157.86'}
          preserveAspectRatio="xMidYMin slice"
          fill="none"
          stroke="#2b2d2f"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="absolute inset-0 size-full"
        >
          {/* The markup is this package's own fixed glyph set, never user data. */}
          <g
            data-glyph={glyph}
            transform="translate(57 17) scale(2.15)"
            dangerouslySetInnerHTML={{ __html: glyphs[glyph].svg }}
          />
        </svg>
      )}
    </span>
  );
}
