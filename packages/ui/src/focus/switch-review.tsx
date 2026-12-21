// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import { type Preset, presets } from './session-model';
type Pending = {
  next: Preset;
  phase: 'prepare' | 'graph' | 'failed' | 'offline';
};
export function useSwitchReview(
  current: Preset,
  load: (next: Preset) => void,
  study: boolean,
) {
  const [pending, set] = useState<Pending>();

  const request = (next: Preset) => {
    if (study) set({ next, phase: 'prepare' });
    else load(next);
  };
  const ready = (next: Preset) => {
    set(undefined);
    load(next);
  };
  const confirmed = pending?.phase === 'graph' ? pending.next : current;
  const next =
    presets[(presets.indexOf(pending?.next ?? current) + 1) % presets.length]!;
  const phase = pending?.phase;
  const panel = pending && (
    <section
      className="rf-switch-study rf-paper"
      aria-label="Preset transition"
    >
      <small>Simulated switch</small>
      <strong role="status">
        {phase === 'offline'
          ? 'Connection lost · Sound unknown'
          : confirmed.name +
            ' playing · ' +
            (phase === 'graph'
              ? 'Loading graph'
              : phase === 'failed'
                ? pending.next.name + ' unavailable'
                : 'Preparing ' + pending.next.name)}
      </strong>
      <div className="flex flex-wrap gap-1">
        {phase === 'prepare' && (
          <>
            <Button
              size="sm"
              onClick={() => set({ ...pending, phase: 'graph' })}
            >
              Confirm sound
            </Button>
            <Button size="sm" variant="outline" onClick={() => request(next)}>
              Skip to {next.name}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => set({ ...pending, phase: 'failed' })}
            >
              Fail load
            </Button>
          </>
        )}
        {phase === 'graph' && (
          <Button size="sm" onClick={() => ready(pending.next)}>
            Show graph
          </Button>
        )}
        {phase === 'failed' && (
          <>
            <Button size="sm" onClick={() => request(pending.next)}>
              Retry
            </Button>
            <Button variant="outline" size="sm" onClick={() => set(undefined)}>
              Keep {current.name}
            </Button>
          </>
        )}
        {phase === 'offline' ? (
          <Button onClick={() => ready(pending.next)}>
            Reconnect · Confirm {pending.next.name}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => set({ next: confirmed, phase: 'offline' })}
          >
            Disconnect
          </Button>
        )}
      </div>
    </section>
  );
  return { request, panel, busy: !!pending };
}
