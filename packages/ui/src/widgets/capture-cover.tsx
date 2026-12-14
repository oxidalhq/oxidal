import { useState, useSyncExternalStore } from 'react';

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
          Fill Focus blocks with available capture photos.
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
