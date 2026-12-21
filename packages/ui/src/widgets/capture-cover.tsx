// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { Switch } from '../components/ui/switch';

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
export function CaptureArtworkSetting() {
  const enabled = useSyncExternalStore(subscribe, read, off);
  return (
    <label className="flex min-h-12 items-center justify-between gap-3 px-2 py-2 text-sm">
      <span className="grid gap-1">
        NAM block artwork
        <span className="text-xs text-muted-foreground">
          Show capture photos across the entire block.
        </span>
      </span>
      <Switch
        aria-label="NAM block artwork"
        checked={enabled}
        onCheckedChange={change}
      />
    </label>
  );
}

// A failed or pending request must leave the complete icon and label intact.
export function CaptureCover({ src }: { src: string }) {
  const enabled = useSyncExternalStore(subscribe, read, off);
  return enabled ? <Picture key={src} src={src} /> : null;
}

function Picture({ src }: { src: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <span data-slot="capture-cover" aria-hidden="true" hidden={!loaded}>
      <img
        src={src}
        alt=""
        draggable={false}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(false)}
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

export function ToneBlock({
  src,
  label,
  format,
  by,
  namSize,
  enabled,
  fallback,
}: {
  src?: string;
  label: string;
  format: string;
  by?: string;
  namSize?: string;
  enabled: boolean;
  fallback: ReactNode;
}) {
  const details = [!enabled && 'Bypass', format, by]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      {src && <CaptureCover src={src} />}
      <span
        data-slot="tone-block"
        title={[label, details, namSize && `NAM · ${namSize}`]
          .filter(Boolean)
          .join(' · ')}
        className="flex w-full min-w-0 items-center gap-2.5 self-center text-left"
      >
        <span
          data-slot="tone-gear-icon"
          className="grid size-7 shrink-0 place-items-center [&_svg]:size-7"
        >
          {fallback}
        </span>
        <span className="grid min-w-0 flex-1 grid-cols-1 content-center gap-1">
          <ToneLogo
            compact
            className="h-3 w-auto max-w-full justify-self-start"
          />
          <span className="truncate text-xl leading-tight font-semibold tracking-tight">
            {label}
          </span>
          <span className="truncate text-xs">{details}</span>
          {namSize && (
            <span
              data-slot="capture-nam-size"
              className="truncate font-mono text-xs"
            >
              NAM · {namSize}
            </span>
          )}
        </span>
      </span>
    </>
  );
}
