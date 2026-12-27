// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ImagesSquare } from '@phosphor-icons/react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '../components/ui/button';
import { Switch } from '../components/ui/switch';
import type { GlyphKey } from '../lib/block-glyphs';
import type { OxidalEffectId } from '../lib/oxidal-art';
import { usePhotoAttempt } from '../lib/photo-retry';
import { CaptureArt } from './capture-art';
import { EffectArt } from './effect-art';

const key = 'oxidal.focus.capture-artwork';
let temporary: boolean | undefined;

function read() {
  if (temporary !== undefined) return temporary;
  try {
    return window.localStorage.getItem(key) === 'on';
  } catch {
    return false;
  }
}

function subscribe(refresh: () => void) {
  window.addEventListener(key, refresh);
  window.addEventListener('storage', refresh);
  return () => {
    window.removeEventListener(key, refresh);
    window.removeEventListener('storage', refresh);
  };
}

function change(enabled: boolean) {
  try {
    window.localStorage.setItem(key, enabled ? 'on' : 'off');
    temporary = undefined;
  } catch {
    temporary = enabled;
  }
  window.dispatchEvent(new Event(key));
}

const off = () => false;

/** The same setting as a button, for the canvas tools beside Map and Tree. */
export function BlockPicturesButton() {
  const enabled = useSyncExternalStore(subscribe, read, off);
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Block pictures"
      title={enabled ? 'Hide block pictures' : 'Show block pictures'}
      aria-pressed={enabled}
      onClick={() => change(!enabled)}
      // An upright phone has no room for it. The switch is also in Rig preferences.
      className="max-[429px]:hidden"
    >
      <ImagesSquare weight={enabled ? 'fill' : 'regular'} aria-hidden="true" />
    </Button>
  );
}

export function CaptureArtworkSetting() {
  const enabled = useSyncExternalStore(subscribe, read, off);
  return (
    <label className="flex min-h-12 items-center justify-between gap-3 px-2 py-2 text-sm">
      <span className="grid gap-1">
        Block pictures
        <span className="text-xs text-muted-foreground">
          Fill each block with its photo or picture. Select one to see its
          settings.
        </span>
      </span>
      <Switch
        aria-label="Block pictures"
        checked={enabled}
        onCheckedChange={change}
      />
    </label>
  );
}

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
  const enabled = useSyncExternalStore(subscribe, read, off);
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
  const enabled = useSyncExternalStore(subscribe, read, off);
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

// A rig can be restored before the player has ever opened the catalogue.
// Only allow the compact mark after a visible, loaded primary logo.
const contextKey = 'oxidal.tone3000.logo-seen';
export function ToneLogo({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const [short] = useState(() => {
    try {
      return compact && sessionStorage.getItem(contextKey) === 'yes';
    } catch {
      return false;
    }
  });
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
