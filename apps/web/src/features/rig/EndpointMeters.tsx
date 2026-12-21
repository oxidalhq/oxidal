// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Meter } from '@oxidal/design-system/widgets/meter';

import { useResource } from '../../resourceContext';

/** Reuse the edge readings. Missing channels must never look like a 0 dBFS peak. */
export function EndpointMeters({ side }: { side: 'input' | 'output' }) {
  const data = useResource();
  const channels = data?.levels?.[side];
  const state =
    !data || data.state === 'disconnected' ? 'unavailable' : data.state;
  return (
    <div
      className="grid gap-2"
      role="group"
      aria-label={side === 'input' ? 'Input peaks' : 'Output peaks'}
    >
      <span className="text-sm font-medium">
        Peak · dBFS
        {state === 'stale'
          ? ' · Waiting for readings'
          : state === 'unavailable'
            ? ' · Unavailable'
            : ''}
      </span>
      {['Left', 'Right'].map((label, i) => (
        <Meter
          key={label}
          label={label}
          unit="dBFS"
          value={channels?.[i] ?? null}
          state={state}
        />
      ))}
    </div>
  );
}
