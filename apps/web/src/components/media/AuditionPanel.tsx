// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowLeft, ArrowsClockwise } from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { ActionRow } from '@oxidal/design-system/components/form-layout';
import { Caption, Title } from '@oxidal/design-system/components/text';
import {
  Audition,
  type AuditionCommand,
  type AuditionState,
  type Take,
} from '@oxidal/design-system/patterns/audition';

import { deviceError, deviceSentence } from '../../lib/friendlyError';

const endpoint = '/api/v1/audition';
const valid = (state: AuditionState) => {
  if (
    !state ||
    !Array.isArray(state.sounds) ||
    !Array.isArray(state.recordings) ||
    !Array.isArray(state.preferences)
  )
    return false;
  if (
    !state.recordings.every(
      (r) =>
        typeof r?.title === 'string' &&
        Number.isFinite(r.seconds) &&
        typeof r.id === 'string',
    ) ||
    !state.sounds.every(
      (s) => typeof s?.revision === 'string' && typeof s.name === 'string',
    )
  )
    return false;
  const c = state.comparison;
  if (c === null) return true;
  if (
    !c ||
    typeof c.id !== 'string' ||
    !c.passage ||
    !Array.isArray(c.stale) ||
    !Array.isArray(c.takes) ||
    typeof c.revealed !== 'boolean'
  )
    return false;
  switch (c.status) {
    case 'rendering':
    case 'cancelled':
    case 'failed':
      return true;
    case 'ready':
      return (
        !!c.kept ||
        c.stale.length > 0 ||
        (c.takes.length === 3 &&
          c.takes
            .map((t) => t.label)
            .sort()
            .join('') === 'ABC' &&
          c.takes.every(
            (t) =>
              typeof t.url === 'string' && t.url.startsWith(endpoint + '/'),
          ))
      );
    default:
      return false;
  }
};

async function request(
  signal: AbortSignal,
  command?: AuditionCommand,
): Promise<AuditionState> {
  const result = await fetch(endpoint, {
    cache: 'no-store',
    signal,
    ...(command
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
        }
      : {}),
  });
  const data = await result.json();
  if (!result.ok)
    throw deviceError(
      {
        ...data,
        code: data?.code ?? 'invalid',
        error: data?.error ?? data?.message,
      },
      result.status,
      'Could not update the audition.',
    );
  if (!valid(data)) throw new Error('Unexpected audition state');
  return data;
}

async function preview(context: AudioContext, take: Take, signal: AbortSignal) {
  const response = await fetch(take.url, {
    signal,
    cache: 'no-store',
    mode: 'same-origin',
    redirect: 'error',
  });
  if (!response.ok) throw new Error('Preview unavailable');
  return context.decodeAudioData(await response.arrayBuffer());
}

// Only request the selected passage. The analysis service returns a small
// level-matched mono WAV without cueing the player or saving a new asset.
async function backingClip(
  context: AudioContext,
  song: string,
  start: number,
  seconds: number,
  signal: AbortSignal,
) {
  if (!Number.isFinite(start) || start < 0 || !(seconds >= 2 && seconds <= 20))
    throw new Error('Invalid backing interval');
  const response = await fetch('/api/v1/listen', {
    method: 'POST',
    mode: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'song',
      song,
      start,
      seconds,
      send: { audio: true },
    }),
  });
  if (!response.ok) throw new Error('Backing unavailable');
  const { wav } = await response.json();
  if (typeof wav !== 'string' || wav.length > 1_300_000)
    throw new Error('Invalid backing preview');
  const data = Uint8Array.from(atob(wav), (c) => c.charCodeAt(0));
  return context.decodeAudioData(data.buffer);
}

const success: Partial<Record<AuditionCommand['action'], string>> = {
  save_preference: 'Preference saved on this device.',
  correct: 'Correction saved.',
  forget: 'Entry forgotten.',
  reset: 'Preferences and notes reset.',
  discard: 'Comparison discarded.',
};

// The comparison lives on the device. Leaving closes local browser playback.
// Reading again resumes a job or result without resending a previous write.
export function AuditionPanel({
  onClose,
  locked,
  tracks = [],
}: {
  onClose: () => void;
  locked: boolean;
  tracks?: { id: string; title: string; seconds: number }[];
}) {
  const [state, setState] = useState<AuditionState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const inFlight = useRef<{
    request: AbortController;
    writing: boolean;
  } | null>(null);
  const update = useCallback(async (command?: AuditionCommand) => {
    const current = inFlight.current;
    if (current?.writing || (current && !command)) return;
    current?.request.abort();
    const controller = new AbortController();
    inFlight.current = { request: controller, writing: !!command };
    try {
      const result = await request(controller.signal, command);
      if (!controller.signal.aborted) {
        setState(result);
        setError('');
        setNotice(command ? (success[command.action] ?? '') : '');
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(
          deviceSentence(
            cause,
            command ? 'update the audition' : 'read the audition',
          ),
        );
        setNotice('');
      }
    } finally {
      if (!controller.signal.aborted) {
        inFlight.current = null;
        setBusy(false);
      }
    }
  }, []);
  useEffect(() => {
    const refresh = () => void update();
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      inFlight.current?.request.abort();
      inFlight.current = null;
    };
  }, [update]);
  const rendering = state?.comparison?.status === 'rendering';
  useEffect(() => {
    if (!rendering) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void update();
    }, 750);
    return () => window.clearInterval(timer);
  }, [rendering, update]);

  return (
    <section
      className="mx-auto grid w-full max-w-2xl min-w-0 gap-3"
      aria-label="DI comparison"
      onChangeCapture={() => {
        if (error) setError('');
      }}
    >
      <ActionRow className="justify-between">
        <Button variant="ghost" onClick={onClose}>
          <ArrowLeft aria-hidden="true" />
          DI and reamps
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void update()}>
          <ArrowsClockwise aria-hidden="true" />
          Refresh
        </Button>
      </ActionRow>
      <Title as="h2">Blind audition</Title>
      {error && <Caption role="alert">{error}</Caption>}
      {notice && <Caption role="status">{notice}</Caption>}
      {locked && (
        <Caption>
          Check the connection, finish any recording and turn off Protect to
          make changes.
        </Caption>
      )}
      {!state && !error && (
        <Caption role="status">Reading your recordings and sounds…</Caption>
      )}
      {busy && <Caption role="status">Updating the comparison…</Caption>}
      {state && (
        <Audition
          state={state}
          busy={busy}
          locked={locked}
          send={(command) => {
            setBusy(true);
            void update(command);
          }}
          load={preview}
          backing={{ tracks, load: backingClip }}
        />
      )}
    </section>
  );
}
