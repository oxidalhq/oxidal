// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
} from '@oxidal/design-system/components/sheet';
import { Caption } from '@oxidal/design-system/components/text';

import { type MonitoringHistory, monitoringHistory } from './api';
import { rigHealth } from './sessionHealth';

const pct = (n: number | null) => (n == null ? '—' : Math.round(n) + '%');
const db = (n: number | null) => (n == null ? '—' : n.toFixed(1));
const duration = (ms: number) =>
  ms < 60000
    ? (ms / 1000).toFixed(1) + ' s'
    : Math.floor(ms / 60000) + 'm ' + Math.floor((ms / 1000) % 60) + 's';

function Snapshot({
  data,
  preset,
}: {
  data: MonitoringHistory;
  preset: Parameters<typeof rigHealth>[1];
}) {
  const { total, scenes, last, samples, events, switches } = rigHealth(
    data.records,
    preset,
  );
  return (
    <>
      {(data.storage_error ||
        data.skipped_records > 0 ||
        data.dropped_samples > 0) && (
        <p role="status" className="text-sm text-brand">
          History is incomplete. {data.skipped_records} skipped records ·{' '}
          {data.dropped_samples} dropped samples.
        </p>
      )}
      {!samples ? (
        <Caption>
          No fresh audio samples for this rig in recent history. Play for a few
          seconds and refresh.
        </Caption>
      ) : (
        <>
          <div className="grid gap-1">
            <div className="text-xs small-caps text-muted-foreground">
              Recorded session · {new Date(last).toLocaleString()}
            </div>
            <div className="font-display text-2xl">
              {total.intervals
                ? duration(total.ms) + ' observed'
                : 'Waiting for another reading'}
            </div>
            <Caption>
              {samples} samples · {total.xruns ?? '—'} xruns within scenes ·{' '}
              {switches ?? '—'} across switches
            </Caption>
          </div>
          <dl className="grid grid-cols-2 gap-x-5 gap-y-3 border-y border-border py-4">
            {(
              [
                ['DSP p95', total.dsp],
                ['Device CPU', total.cpu],
              ] as const
            ).map(([label, n]) => (
              <div key={label}>
                <dt className="text-sm">{label}</dt>
                <dd className="font-mono text-lg">
                  {pct(n)}
                  {n != null && (
                    <div className="mt-1 h-1 rounded-full bg-wire/30">
                      <div
                        className={
                          n >= 85
                            ? 'h-full rounded-full bg-brand'
                            : 'h-full rounded-full bg-foreground'
                        }
                        style={{ width: Math.min(n, 100) + '%' }}
                      />
                    </div>
                  )}
                </dd>
              </div>
            ))}
            {(
              [
                ['Input', total.input],
                ['Output', total.output],
              ] as const
            ).map(([label, n]) => (
              <div key={label}>
                <dt className="text-sm">{label} peak</dt>
                <dd className="font-mono text-lg">
                  {db(n)} <span className="text-xs">dBFS</span>
                </dd>
              </div>
            ))}
          </dl>
          <Caption>
            Highest readings observed. {total.clips ?? '—'} output clips across
            both channels within scenes.
          </Caption>
          {total.clips ? (
            <p className="text-sm text-brand">
              Lower the output level and check the loudest scene again.
            </p>
          ) : (
            !!total.xruns && (
              <p className="text-sm text-brand">
                If you hear clicks, check DSP load and try a larger audio
                buffer.
              </p>
            )
          )}
          <section className="grid gap-2">
            <h3 className="font-semibold">Scene comparison</h3>
            <table className="w-full text-right text-xs tabular-nums">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="text-left">Scene</th>
                  <th>Time</th>
                  <th>DSP p95</th>
                  <th>Xruns</th>
                  <th>Out dBFS</th>
                </tr>
              </thead>
              <tbody>
                {scenes.map((s, i) => (
                  <tr className="border-t border-border" key={i}>
                    <th className="max-w-24 py-2 text-left font-medium wrap-anywhere">
                      {s.name}
                    </th>
                    <td>{s.intervals ? duration(s.ms) : '—'}</td>
                    <td>{pct(s.dsp)}</td>
                    <td>{s.xruns ?? '—'}</td>
                    <td>{db(s.output)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {events.length > 0 && (
            <section>
              <h3 className="mb-2 font-semibold">Recent incidents</h3>
              {events.slice(0, 10).map((event, i) => (
                <div
                  key={i}
                  className="flex flex-wrap justify-between gap-x-2 border-t border-border py-2 text-xs"
                >
                  <span>
                    {new Date(event.at).toLocaleTimeString()} · {event.name}
                  </span>
                  <span className="font-mono">
                    {[
                      event.xruns ? event.xruns + ' × xrun' : '',
                      event.clips ? event.clips + ' × clip' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              ))}
            </section>
          )}
          <Caption>
            Only consecutive readings from the latest recorder session count
            toward time and incident totals. Gaps and restarts are excluded. A
            dash means unavailable. Switch counts include changes into and out
            of this rig.
          </Caption>
        </>
      )}
    </>
  );
}

/** Read-only Focus report. @see docs/monitoring.md */
export function RigHealth({
  preset,
  name,
  close,
  load = monitoringHistory,
}: {
  preset?: Parameters<typeof rigHealth>[1] | null;
  name?: string | null;
  close: () => void;
  load?: typeof monitoringHistory;
}) {
  const [data, set] = useState<MonitoringHistory | null>(null);
  const [failed, fail] = useState(false);
  const [version, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void load(signal).then(
      (result) => {
        if (!signal.aborted) set(result);
      },
      () => {
        if (!signal.aborted) fail(true);
      },
    );
    return () => controller.abort();
  }, [load, version]);
  const change = (open: boolean) => {
    if (!open) close();
  };
  return (
    <Sheet open onOpenChange={change}>
      <SheetContent onOpenChange={change}>
        <SheetHeader
          title="Rig health"
          description={preset ? name || preset.id : 'Session report'}
          closeLabel="Close rig health"
        />
        <SheetBody>
          {!preset ? (
            <Caption>Start a saved rig to see its recorded readings.</Caption>
          ) : failed ? (
            <p role="alert">Could not read device history. Try refreshing.</p>
          ) : data ? (
            <Snapshot data={data} preset={preset} />
          ) : (
            <p role="status">Reading device history…</p>
          )}
        </SheetBody>
        <SheetFooter>
          <Button variant="ghost" asChild>
            <a href="/api/v1/monitor/history/export" download>
              Export device history
            </a>
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              fail(false);
              set(null);
              refresh((v) => v + 1);
            }}
          >
            Refresh
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
