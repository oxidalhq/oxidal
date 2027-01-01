// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import type { GlyphKey } from '../lib/block-glyphs';
import { useBlockStyle } from '../lib/block-style';
import type { OxidalEffectId } from '../lib/oxidal-art';
import { usePhotoAttempt } from '../lib/photo-retry';
import { contextKey, toneLogoSeen } from '../lib/tone-logo';
import { CaptureArt } from './capture-art';
import { EffectArt } from './effect-art';

/** An effect's picture, or plain gear for a capture, in place of a photo. */
export function DrawingCover({
  glyph,
  art,
  lv2,
}: {
  glyph?: GlyphKey;
  /** One of Oxidal's own effects, which has its own pedal. */
  art?: OxidalEffectId;
  /** Another plug-in, which shows the LV2 pedal. */
  lv2?: boolean;
}) {
  const enabled = useBlockStyle() === 'pictures';
  if (!enabled) return null;
  return (
    <span data-slot="drawing-cover" aria-hidden="true">
      {art || lv2 ? (
        <EffectArt effect={art} glyph={glyph} className="size-full" />
      ) : (
        <CaptureArt glyph={glyph} className="size-full" />
      )}
    </span>
  );
}

// A failed or pending request must leave the complete icon and label intact.
export function CaptureCover({ src }: { src: string }) {
  const enabled = useBlockStyle() === 'pictures';
  return enabled ? <Picture key={src} src={src} /> : null;
}

function Picture({ src }: { src: string }) {
  const [state, setState] = useState<'waiting' | 'loaded' | 'failed'>(
    'waiting',
  );
  const loaded = state === 'loaded';
  const attempt = usePhotoAttempt();
  const [tried, setTried] = useState(attempt);
  if (!loaded && tried !== attempt) {
    setTried(attempt);
    setState('waiting');
  }
  return (
    <span
      data-slot="capture-cover"
      data-waiting={state === 'waiting' || undefined}
      aria-hidden="true"
      hidden={!loaded}
    >
      <img
        key={tried}
        src={src}
        alt=""
        draggable={false}
        decoding="async"
        onLoad={(event) => {
          // Wait until it can be painted, so the block never flashes empty.
          const show = () => setState('loaded');
          const image = event.currentTarget;
          if (image.decode) image.decode().then(show, show);
          else show();
        }}
        onError={() => setState('failed')}
      />
    </span>
  );
}

export function ToneLogo({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const [short] = useState(() => compact && toneLogoSeen());
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = ref.current;
    if (!image || short || typeof IntersectionObserver === 'undefined') return;
    const seen = new IntersectionObserver(
      (entries) => {
        if (
          !entries.some(
            (e) => e.isIntersecting && e.intersectionRatio >= 0.9,
          ) ||
          !image.naturalWidth
        )
          return;
        try {
          sessionStorage.setItem(contextKey, 'yes');
        } catch {
          /* Keep using full logos. */
        }
        seen.disconnect();
      },
      { threshold: 0.9 },
    );
    const observe = () => seen.observe(image);
    if (image.complete) observe();
    else image.addEventListener('load', observe);
    return () => {
      image.removeEventListener('load', observe);
      seen.disconnect();
    };
  }, [short]);
  return (
    <img
      ref={ref}
      src={short ? '/brand/credits/t3k.svg' : '/brand/credits/tone3000.svg'}
      alt="TONE3000"
      draggable={false}
      className={className}
    />
  );
}
