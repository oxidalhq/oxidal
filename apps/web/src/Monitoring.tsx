// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { Button } from '@oxidal/design-system/components/button';
import { ChartContainer } from '@oxidal/design-system/components/chart';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@oxidal/design-system/components/tabs';
import { Caption } from '@oxidal/design-system/components/text';
import { Meter } from '@oxidal/design-system/widgets/meter';

import type { Monitoring as Readings } from './api';
import { ControlAudit } from './ControlAudit';
import {
  type MonitorReading,
  refreshMonitorFeed,
  useMonitorReadings,
} from './monitorFeed';
import { MonitoringHistory } from './MonitoringHistory';
type Point = {
  time: string;
  left: number | null;
  right: number | null;
  deadline: number | null;
  cpu: number | null;
  memory: number | null;
  temperature: number | null;
  xruns: number | null;
};
const colour = {
  left: { label: 'Left', color: 'var(--control-accent)' },
  right: { label: 'Right', color: 'var(--chart-secondary)', dashed: true },
};
const tooltipStyle = {
  background: 'var(--popover)',
  color: 'var(--popover-foreground)',
  border: '1px solid var(--border)',
  borderRadius: 6,
};
/** The daemon names engines; the player knows presets. */
const SOURCE_LABELS: Record<string, string> = {
  'Saved preset': 'TONE3000 preset',
  'Mixed rig': 'Preset with scenes',
  'LV2 graph': 'Effects preset',
};
const sourceLabel = (source: string) => SOURCE_LABELS[source] ?? source;
const ms = (us: number | null | undefined) =>
  us == null ? '—' : (us / 1000).toFixed(2);
const number = (value: number | null | undefined, suffix = '') =>
  value == null ? 'Unavailable' : `${value.toFixed(1)}${suffix}`;
function ChannelMeter({
  label,
  channel,
  clips,
  stale,
}: {
  label: string;
  channel: NonNullable<Readings['audio']>['input'][number] | undefined;
  clips: number;
  stale: boolean;
}) {
  const live = !stale && channel !== undefined;
  const peakLabel = `${label} peak`;
  return (
    <div className="min-w-0 border-b border-border py-2">
      <div
        role={live ? undefined : 'img'}
        aria-label={live ? undefined : peakLabel + ': No live reading'}
      >
        <div aria-hidden={live ? undefined : true}>
          <Meter
            label={peakLabel}
            value={live ? channel.peak_dbfs : null}
            rms={live ? channel.rms_dbfs : undefined}
            peak={live ? channel.peak_dbfs : undefined}
            state={live ? 'live' : 'unavailable'}
          />
        </div>
      </div>
      <span className="font-mono text-xs text-muted-foreground tabular-nums">
        {clips > 0
          ? `Clip · ${clips}`
          : stale
            ? 'No live reading'
            : `RMS ${number(channel?.rms_dbfs)}`}
      </span>
    </div>
  );
}
export function Monitoring({ displayMode }: { displayMode: string }) {
  const [state, setState] = useState<Readings | null>(null);
  const [tab, setTab] = useState('live');
  const [history, setHistory] = useState<Point[]>([]);
  const [error, setError] = useState('');
  const [frozen, setFrozen] = useState(false);
  const [slow, setSlow] = useState(false);
  const [baseline, setBaseline] = useState([0, 0, 0, 0]);
  const latest = useRef(0);
  const lastAudio = useRef<{
    source: string | null | undefined;
    frames: number;
  } | null>(null);
  const every = slow || displayMode === 'epaper' ? 5000 : 1000;
  const accepted = useRef(-Infinity);
  function accept(feed: MonitorReading) {
    if (feed.disconnected) {
      setError(
        feed.link == null
          ? 'Disconnected · readings are stale'
          : 'Monitoring sampler is stale',
      );
      return;
    }
    const next = feed.snapshot;
    if (!next || feed.at == null) return;
    // Other views may keep the shared feed faster; Slow refresh still thins this page.
    if (feed.at - accepted.current < every - 100) return;
    accepted.current = feed.at;
    setState(next);
    setError('');
    if (next.audio) {
      if (
        lastAudio.current &&
        (lastAudio.current.source !== next.source ||
          next.audio.frames < lastAudio.current.frames)
      )
        setBaseline([0, 0, 0, 0]);
      lastAudio.current = {
        source: next.source,
        frames: next.audio.frames,
      };
    }
    if (next.sequence !== latest.current) {
      latest.current = next.sequence;
      const valid =
        next.audio && next.audio_age_ms != null && next.audio_age_ms < 3000;
      setHistory((h) => [
        ...h.slice(-119),
        {
          time: new Date().toLocaleTimeString(),
          left: valid ? next.audio!.output[0].peak_dbfs : null,
          right: valid ? next.audio!.output[1].peak_dbfs : null,
          deadline:
            valid && next.audio!.deadline_us > 0
              ? (100 * next.audio!.process_us_p95) / next.audio!.deadline_us
              : null,
          cpu: next.host.cpu_percent ?? null,
          memory:
            next.host.memory_used_bytes != null
              ? next.host.memory_used_bytes / 1048576
              : null,
          temperature: next.host.temperature_c ?? null,
          xruns: valid ? (next.xruns ?? null) : null,
        },
      ]);
    }
  }
  useMonitorReadings(every, (feed) => {
    if (!frozen) accept(feed);
  });
  const stale =
    !!error ||
    !state?.audio ||
    state.audio_age_ms == null ||
    state.audio_age_ms >= 3000;
  const channels = [
    ...(state?.audio?.input ?? []),
    ...(state?.audio?.output ?? []),
  ];
  const stream = state?.stream;
  return (
    <section
      className="grid min-w-0 gap-4 py-1"
      aria-label="Audio and system monitoring"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          role="status"
          aria-label="Monitoring state"
          className="m-0 inline-flex items-center gap-2 font-semibold before:size-2 before:rounded-full before:border before:border-muted-foreground data-[live]:before:border-brand data-[live]:before:bg-brand"
          data-live={
            (!frozen && !error && !!state?.source && !stale) || undefined
          }
        >
          {frozen
            ? 'Frozen readings'
            : error ||
              (state?.source
                ? `${sourceLabel(state.source)} · ${stale ? 'waiting for live readings' : 'live'}`
                : 'Audio stopped')}
        </p>
        <div className="flex flex-wrap items-center gap-1 [&_button[aria-pressed=true]]:bg-secondary">
          <Button
            variant="ghost"
            aria-label={frozen ? 'Resume readings' : 'Freeze readings'}
            aria-pressed={frozen}
            onClick={() => {
              // Resuming asks the shared feed for a fresh reading at once.
              if (frozen) {
                accepted.current = -Infinity;
                refreshMonitorFeed();
              }
              setFrozen((v) => !v);
            }}
          >
            {frozen ? 'Resume' : 'Freeze'}
          </Button>
          <Button
            variant="ghost"
            aria-label="Reset view"
            onClick={() => {
              setBaseline(channels.map((c) => c.clips));
              setHistory([]);
            }}
          >
            Reset
          </Button>
          <Button
            variant="ghost"
            aria-pressed={slow || displayMode === 'epaper'}
            disabled={displayMode === 'epaper'}
            onClick={() => setSlow((v) => !v)}
          >
            Slow refresh
          </Button>
        </div>
      </div>
      {/* Tabs, so the history, the control changes and the measurement
          notes are not pushed far below the live charts. */}
      <Tabs value={tab} onValueChange={setTab} className="grid min-w-0 gap-4">
        <TabsList aria-label="Diagnostics">
          <TabsTrigger value="live">Live</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="changes">Control changes</TabsTrigger>
          <TabsTrigger value="about">About these readings</TabsTrigger>
        </TabsList>
        <TabsContent value="live" className="grid min-w-0 gap-4">
          <div
            className="grid min-w-0 gap-x-4 border-t border-border sm:grid-cols-2"
            aria-label="Levels"
          >
            {['Input L', 'Input R', 'Output L', 'Output R'].map((label, i) => (
              <ChannelMeter
                key={label}
                label={label}
                channel={channels[i]}
                clips={Math.max(
                  0,
                  (channels[i]?.clips ?? 0) - (baseline[i] ?? 0),
                )}
                stale={stale}
              />
            ))}
          </div>
          <div className="grid min-w-0 gap-3 lg:grid-cols-2">
            <ChartContainer label="Output peak · dBFS" config={colour}>
              <LineChart
                accessibilityLayer
                data={history}
                margin={{ left: 0, right: 5 }}
              >
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="time" hide />
                <YAxis
                  width={38}
                  domain={[-60, 0]}
                  ticks={[-60, -30, 0]}
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                />
                <ReferenceLine y={0} stroke="var(--destructive)" />
                <Tooltip contentStyle={tooltipStyle} />
                <Line
                  name="Left dBFS"
                  type="linear"
                  dataKey="left"
                  stroke="var(--color-left)"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  name="Right dBFS"
                  type="linear"
                  dataKey="right"
                  stroke="var(--color-right)"
                  strokeDasharray="6 4"
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ChartContainer>
            <ChartContainer
              label="Processing budget · %"
              config={{
                deadline: { label: 'DSP p95', color: 'var(--control-accent)' },
                cpu: {
                  label: 'System CPU',
                  color: 'var(--chart-secondary)',
                  dashed: true,
                },
              }}
            >
              <AreaChart accessibilityLayer data={history}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="time" hide />
                <YAxis
                  width={38}
                  domain={[0, 100]}
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                />
                <ReferenceLine y={100} stroke="var(--destructive)" />
                <Tooltip contentStyle={tooltipStyle} />
                <Area
                  name="DSP deadline %"
                  type="linear"
                  dataKey="deadline"
                  stroke="var(--color-deadline)"
                  fill="var(--color-deadline)"
                  fillOpacity={0.12}
                  isAnimationActive={false}
                />
                <Line
                  name="System CPU %"
                  type="linear"
                  dataKey="cpu"
                  stroke="var(--color-cpu)"
                  strokeDasharray="6 4"
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ChartContainer>
          </div>
          <div className="grid min-w-0 gap-3 lg:grid-cols-2">
            <ChartContainer
              label="Memory & temperature"
              config={{
                memory: { label: 'RAM · MiB', color: 'var(--control-accent)' },
                temperature: {
                  label: 'CPU · °C',
                  color: 'var(--chart-secondary)',
                  dashed: true,
                },
              }}
            >
              <LineChart accessibilityLayer data={history}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="time" hide />
                <YAxis
                  yAxisId="memory"
                  width={42}
                  domain={[0, 'auto']}
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                />
                <YAxis
                  yAxisId="temperature"
                  orientation="right"
                  width={30}
                  domain={[0, 100]}
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Line
                  yAxisId="memory"
                  name="RAM MiB"
                  dataKey="memory"
                  stroke="var(--color-memory)"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="temperature"
                  name="CPU °C"
                  dataKey="temperature"
                  stroke="var(--color-temperature)"
                  strokeDasharray="6 4"
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ChartContainer>
            <ChartContainer
              label="Audio recovery · xruns"
              config={{
                xruns: { label: 'Worker total', color: 'var(--destructive)' },
              }}
            >
              <LineChart accessibilityLayer data={history}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="time" hide />
                <YAxis
                  width={38}
                  domain={[0, 'auto']}
                  allowDecimals={false}
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Line
                  name="Recovered xruns"
                  type="stepAfter"
                  dataKey="xruns"
                  stroke="var(--color-xruns)"
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ChartContainer>
          </div>
          <dl className="m-0 grid grid-cols-2 border-t border-border sm:grid-cols-3 [&_dd]:m-0 [&_dd]:font-mono [&_dd]:break-words [&_dd]:tabular-nums [&_dt]:text-xs [&_dt]:text-muted-foreground [&>div]:grid [&>div]:min-w-0 [&>div]:gap-0.5 [&>div]:border-b [&>div]:border-border [&>div]:py-2 [&>div]:pr-2">
            <div>
              <dt className="text-muted-foreground">
                Recent block time p50 / p95 / max
              </dt>
              <dd className="font-mono">
                {stale || !state?.audio
                  ? 'Unavailable'
                  : `${ms(state.audio.process_us_p50)} / ${ms(state.audio.process_us_p95)} / ${ms(state.audio.process_us_max)} ms of ${ms(state.audio.deadline_us)}`}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                Session peak / missed deadlines
              </dt>
              <dd className="font-mono">
                {stale ||
                state?.audio?.process_us_peak == null ||
                state.audio.deadline_misses == null
                  ? 'Unavailable'
                  : `${ms(state.audio.process_us_peak)} ms / ${state.audio.deadline_misses}`}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Sample rate / period</dt>
              <dd>
                {stream
                  ? `${stream.input.sample_rate} Hz / ${stream.input.period_frames} frames`
                  : 'Unavailable'}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                Capture / playback buffer
              </dt>
              <dd>
                {stream
                  ? `${stream.input.period_frames * stream.input.periods} / ${stream.output.period_frames * stream.output.periods} frames`
                  : 'Unavailable'}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">System CPU</dt>
              <dd>{number(error ? null : state?.host.cpu_percent, '%')}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Per-core CPU</dt>
              <dd>
                {!error && state?.host.cpu_cores?.length
                  ? state.host.cpu_cores
                      .map(
                        ({ core, percent }) =>
                          `CPU ${core} · ${number(percent, '%')}`,
                      )
                      .join(' / ')
                  : 'Unavailable'}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Audio thread CPU</dt>
              <dd>
                {stale || state?.audio?.audio_cpu == null
                  ? 'Unavailable'
                  : `Last observed on CPU ${state.audio.audio_cpu}`}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">CPU temperature</dt>
              <dd>{number(state?.host.temperature_c, ' °C')}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Memory used</dt>
              <dd>
                {state?.host.memory_used_bytes != null
                  ? `${Math.round(state.host.memory_used_bytes / 1048576)} / ${Math.round((state.host.memory_total_bytes ?? 0) / 1048576)} MiB`
                  : 'Unavailable'}
              </dd>
            </div>
          </dl>
          {state?.error && (
            <p
              role="alert"
              className="mb-4 min-w-0 rounded-lg border border-destructive px-3 py-2.5 wrap-anywhere text-destructive"
            >
              {state.error}
            </p>
          )}
        </TabsContent>
        <TabsContent value="history">
          <MonitoringHistory />
        </TabsContent>
        <TabsContent value="changes">
          <ControlAudit />
        </TabsContent>
        <TabsContent value="about" className="grid gap-2">
          <Caption className="break-words">
            TONE3000 audio: {state?.audio_phase || 'reading'} · Effects audio:{' '}
            {state?.graph_phase || 'reading'} · Portable rigs:{' '}
            {state?.rig_phase || 'reading'}
            {stream &&
              ` · ${stream.input.endpoint} → ${stream.output.endpoint}`}
          </Caption>

          <Caption>
            Levels measure the mapped DSP input/output, before physical output
            mixing. −120 dBFS is the display floor. Clip counts are full-scale
            samples; Reset view clears only this browser’s history and clip
            hold. The audio interface accepts these settings exactly or refuses
            to start. Processing statistics cover the latest 128 blocks and
            exclude device I/O. Buffer sizes are not a round-trip latency
            measurement. Recovered xruns are counted since audio last started.
            Throttling flags remain unavailable. Charts retain at most 120
            samples in this browser; sampling slows on e-paper and pauses while
            the page is hidden.
          </Caption>
        </TabsContent>
      </Tabs>
    </section>
  );
}
