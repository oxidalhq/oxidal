// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * TONE3000's own catalogue page (its Select flow) in a window over Oxidal:
 * every TONE3000 filter, and the tone picked there comes back to this tab
 * through `/tone3000-picked.html`. The device's existing TONE3000 sign-in
 * downloads it, so the one-time code the window returns is never used.
 * @see docs/tone3000-account.md
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  ModelChoice,
  ToneSelect,
} from '@oxidal/design-system/patterns/model-browser';

import { tone3000Account, tone3000Tone } from '../../api';
import type { Tone } from './useToneCatalogue';

const AUTHORIZE = 'https://www.tone3000.com/api/v1/oauth/authorize';
const CHANNEL = 'oxidal-tone3000';
const WINDOW = 'oxidal-tone3000';

/** TONE3000 gear types each kind of block can use. */
const GEARS: Record<ModelChoice['kind'], string[]> = {
  amp: ['amp', 'amp-cab', 'outboard', 'experimental'],
  cab: ['cab', 'space'],
  pedal: ['pedal', 'outboard', 'experimental'],
};

type Pick = {
  kind: 'oxidal-tone3000-pick';
  state: string;
  tone: number | null;
  canceled: boolean;
  error: string | null;
};
const isPick = (value: unknown): value is Pick =>
  !!value &&
  typeof value === 'object' &&
  (value as Pick).kind === 'oxidal-tone3000-pick' &&
  typeof (value as Pick).state === 'string';

/** Random letters for TONE3000's required `state` and code challenge. */
function randomText(bytes: number) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...data))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** The address of TONE3000's Select page for this pick. */
function selectAddress({
  clientId,
  state,
  origin,
  kind,
  format,
}: {
  clientId: string;
  state: string;
  origin: string;
  kind?: ModelChoice['kind'];
  format?: 'nam' | 'ir';
}) {
  const wanted = kind === 'cab' ? 'ir' : (format ?? (kind ? 'nam' : undefined));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/tone3000-picked.html`,
    response_type: 'code',
    // TONE3000 requires a code challenge. Oxidal never redeems the code (the
    // device is already signed in), so no verifier is kept.
    code_challenge: randomText(32),
    code_challenge_method: 'S256',
    state,
    prompt: 'select_tone',
    menubar: 'true',
    preview: 'true',
  });
  if (kind) params.set('gears', GEARS[kind].join('_'));
  if (wanted) params.set('format', wanted);
  return `${AUTHORIZE}?${params}`;
}

/**
 * The Select window's state for the shared `ModelBrowser`. `onPick` gets
 * each tone picked there, already read from TONE3000 through the device.
 */
export function useToneSelect({
  connected,
  purpose,
  format,
  onPick,
}: {
  connected: boolean;
  purpose: ToneSelect['purpose'];
  /** Only this model format, when the place it is for needs one. */
  format?: 'nam' | 'ir';
  onPick: (tone: Tone) => void;
}): Omit<ToneSelect, 'picked'> & { error: string } {
  const [state, setState] = useState<ToneSelect['state']>('closed');
  const [error, setError] = useState('');
  const [clientId, setClientId] = useState<string | null>(null);
  const waiting = useRef<{ state: string; address: string } | null>(null);
  const opened = useRef<Window | null>(null);
  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);

  // The publishable key is public; it is read before the click so the
  // window opens straight from the click, as browsers require.
  useEffect(() => {
    if (!connected) return;
    let alive = true;
    tone3000Account().then(
      (account) => alive && setClientId(account.client_id ?? null),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [connected]);

  useEffect(() => {
    const receive = (data: unknown) => {
      const asked = waiting.current;
      if (!isPick(data) || !asked || data.state !== asked.state) return;
      waiting.current = null;
      opened.current = null;
      setState('closed');
      if (data.error) setError('TONE3000 did not return a capture.');
      if (!data.tone) return;
      const controller = new AbortController();
      tone3000Tone(data.tone, controller.signal).then(
        (tone) => pick.current(tone),
        () => setError('Could not read the capture picked on TONE3000.'),
      );
    };
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(CHANNEL);
      channel.onmessage = (event) => receive(event.data);
    } catch {
      channel = null;
    }
    const message = (event: MessageEvent) => {
      if (event.origin === window.location.origin) receive(event.data);
    };
    window.addEventListener('message', message);
    return () => {
      channel?.close();
      window.removeEventListener('message', message);
    };
  }, []);

  const start = useCallback(
    (kind: ModelChoice['kind'] | undefined, asTab: boolean) => {
      setError('');
      if (!connected) {
        setState('offline');
        return;
      }
      if (!clientId) {
        setError('Connect your TONE3000 account in Settings › Accounts.');
        return;
      }
      const current = waiting.current;
      // Already open: bring it to the front rather than start again.
      if (current && opened.current && !opened.current.closed && !asTab) {
        opened.current.focus();
        return;
      }
      const ask = randomText(24);
      const address = selectAddress({
        clientId,
        state: ask,
        origin: window.location.origin,
        kind,
        format,
      });
      const win = asTab
        ? window.open(address, '_blank')
        : window.open(address, WINDOW, 'popup,width=1180,height=860');
      if (!win) {
        waiting.current = { state: ask, address };
        setState('blocked');
        return;
      }
      opened.current = win;
      waiting.current = { state: ask, address };
      setState('waiting');
    },
    [clientId, connected, format],
  );

  return {
    state,
    purpose,
    error,
    onOpen: (kind) => start(kind, false),
    onOpenInTab: () => {
      const asked = waiting.current;
      // A tab is only refused when the window was; reuse the same address.
      if (asked && window.open(asked.address, '_blank')) setState('waiting');
    },
    onCancel: () => {
      waiting.current = null;
      opened.current?.close();
      opened.current = null;
      setState('closed');
    },
  };
}
