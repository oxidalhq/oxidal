// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { interval } from '@oxidal/design-system/lib/transpose';
import { TransposePanel } from '@oxidal/design-system/patterns/transpose';

import { type Transpose, transpose } from './api';
import { friendlyError } from './lib/friendlyError';
import { useResource } from './resourceContext';

export function useTranspose() {
  const [value, setValue] = useState<Transpose | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const writing = useRef(false);
  const running = useResource()?.running ?? false;
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function read() {
      try {
        const next = await transpose(undefined, controller.signal);
        if (!controller.signal.aborted) {
          setValue((old) => (old?.revision === next.revision ? old : next));
        }
      } catch {
        if (!controller.signal.aborted) setValue(null);
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(read, 1500);
      }
    }
    if (!pending) void read();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [pending]);
  async function change(update: Partial<Transpose>) {
    if (!value || writing.current) return;
    writing.current = true;
    setPending(true);
    try {
      setValue(await transpose({ ...value, ...update }));
      setError('');
    } catch (cause) {
      setError(friendlyError(cause, 'change transpose'));
    } finally {
      writing.current = false;
      setPending(false);
    }
  }
  const label = value?.enabled
    ? interval(value.semitones)
    : value
      ? 'Off'
      : '—';
  const panel = (
    <>
      {value ? (
        <TransposePanel
          semitones={value.semitones}
          enabled={value.enabled}
          smoothChords={value.smooth_chords ?? false}
          keepTone={value.keep_tone ?? false}
          disabled={pending}
          running={running}
          onChange={(semitones, enabled) => void change({ semitones, enabled })}
          onSound={({ smoothChords, keepTone }) =>
            void change({ smooth_chords: smoothChords, keep_tone: keepTone })
          }
        />
      ) : (
        <p role="status">Waiting for the device…</p>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
  return {
    panel,
    label,
    active: !!value?.enabled,
    semitones: value?.enabled ? value.semitones : 0,
  };
}
