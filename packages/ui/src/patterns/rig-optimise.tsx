// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../components/ui/collapsible';
import { Progress } from '../components/ui/states';
import { Switch } from '../components/ui/switch';
import { Caption } from '../components/ui/text';
import { namSizeLabel } from '../lib/nam-size';
import { rigLevel } from './rig-figures';
import type {
  ProcessingChoice,
  ScreenRequest,
  ScreenResult,
} from './rig-performance';

type Screen = (
  request: ScreenRequest,
  signal: AbortSignal,
) => Promise<ScreenResult>;
type Report = {
  kind: ScreenRequest['kind'];
  results: ScreenResult[];
  ended: boolean;
  error?: string;
};

/** Same p95 limit as the live screens in docs/performance.md. */
const P95_LIMIT = 0.8;
/** The loudness gate: at or below this, a render counts as silent. */
const SILENT_LUFS = -70;
const processingOf = (choice: ProcessingChoice) =>
  JSON.stringify({ ...choice, target_frames: undefined });

const show = (
  value: number | null | undefined,
  format: (value: number) => string,
) =>
  value != null && Number.isFinite(value)
    ? format(value).replace('-', '−')
    : 'Missing';
const micros = (us: number) => Math.round(us) + ' µs';
const loudness = (lufs: number) => lufs.toFixed(1) + ' LUFS';
const highest = (values: number[]) => {
  const known = values.filter((value) => Number.isFinite(value));
  return known.length ? Math.max(...known) : undefined;
};

function rowIssues(row: ScreenResult['rows'][number], budget: number) {
  const timed = [row.p95_us, row.peak_us].every(
    (us) => Number.isFinite(us) && us >= 0,
  );
  return [
    !(row.blocks > 0) && 'Nothing measured',
    !timed && 'Timing missing',
    timed && row.p95_us >= budget * P95_LIMIT && 'Headroom 20% or less',
    row.late !== 0 && 'Late blocks',
    row.invalid !== 0 && 'Invalid samples',
    Number.isFinite(row.peak_dbfs)
      ? row.peak_dbfs >= 0 && 'Peak at 0 dBFS or above'
      : 'Peak level missing',
    row.lufs !== null && Number.isFinite(row.lufs)
      ? row.lufs <= SILENT_LUFS && 'Silent'
      : 'Loudness missing',
  ].filter((issue) => issue !== false);
}

/** Every problem once, with how many checks it affects. Empty means suitable. */
function resultIssues({ rows }: ScreenResult, budget: number) {
  if (!rows.length) return ['No checks returned'];
  const counts = new Map<string, number>();
  for (const issue of rows.flatMap((row) => rowIssues(row, budget)))
    counts.set(issue, (counts.get(issue) ?? 0) + 1);
  return [...counts].map(
    ([issue, count]) => `${issue} in ${count} of ${rows.length} checks`,
  );
}

/** Test the saved settings, then alternatives until one is suitable. A bank
 * has no alternatives. Nothing is reported after the signal aborts. */
async function compare(
  screen: Screen,
  request: Omit<ScreenRequest, 'candidate'>,
  budget: number,
  signal: AbortSignal,
  update: (report: Report) => void,
) {
  const results: ScreenResult[] = [];
  const report = (ended: boolean, error?: string) =>
    update({ kind: request.kind, results: [...results], ended, error });
  report(false);
  try {
    let total = 1;
    for (let candidate = 0; candidate < total; candidate++) {
      const result = await screen({ ...request, candidate }, signal);
      if (signal.aborted) return;
      if (result.candidate !== candidate)
        throw new Error('The result was for different settings.');
      const suitable = !resultIssues(result, budget).length;
      results.push(result);
      if (suitable) break;
      if (candidate === 0 && request.kind === 'rig') total = result.total;
      if (candidate + 1 < total) report(false);
    }
    report(true);
  } catch (error) {
    if (!signal.aborted)
      report(
        true,
        error instanceof Error && error.message
          ? error.message
          : 'No result was returned.',
      );
  }
}

function statusText(
  { kind, results, ended, error }: Report,
  running: boolean,
  budget: number,
) {
  const options = (results[0]?.total ?? 1) - 1;
  if (error) return '';
  if (!ended) {
    if (!running) return 'Test cancelled. Nothing changed.';
    if (kind === 'bank') return 'Testing the bank…';
    return results.length
      ? `Testing option ${results.length} of ${options}…`
      : 'Testing current settings…';
  }
  const last = results.at(-1);
  const suitable = !!last && !resultIssues(last, budget).length;
  if (kind === 'bank')
    return suitable
      ? 'The bank passed offline.'
      : 'The bank has problems. Open the checks to see which rigs.';
  if (suitable)
    return results.length === 1
      ? 'Current settings passed offline. No change needed.'
      : `Option ${results.length - 1} passed offline.`;
  return options > 0
    ? 'No option passed. Unlock size or oversampling, or try a larger buffer.'
    : 'Current settings have problems. These choices leave nothing else to try.';
}

function Result({
  title,
  result,
  budget,
  bank,
  bankNames,
}: {
  title: string;
  result: ScreenResult;
  budget: number;
  bank: boolean;
  bankNames?: Record<string, string>;
}) {
  const { rows } = result;
  const issues = resultIssues(result, budget);
  const p95 = highest(rows.map((row) => row.p95_us));
  const sum = (key: 'late' | 'invalid') =>
    rows.reduce((total, row) => total + row[key], 0);
  const revisions = [...new Set(rows.map((row) => row.revision))];
  const rigName = (revision: string) => {
    const index = revisions.indexOf(revision);
    return (
      bankNames?.[revision] ??
      (index < 0 ? 'Previous rig' : 'Rig ' + (index + 1))
    );
  };
  const facts = [
    ['Highest p95', show(p95, micros) + ' of ' + micros(budget)],
    ['Headroom', show(p95, (us) => Math.floor(100 * (1 - us / budget)) + '%')],
    ['Slowest block', show(highest(rows.map((row) => row.peak_us)), micros)],
    ['Highest peak', show(highest(rows.map((row) => row.peak_dbfs)), rigLevel)],
    ['Late blocks', show(sum('late'), String)],
    ['Invalid samples', show(sum('invalid'), String)],
  ];
  return (
    <section
      aria-label={title}
      className="grid min-w-0 gap-2 rounded-lg border border-border p-3"
    >
      <div className="flex flex-wrap justify-between gap-x-2">
        <h3 className="font-semibold">{title}</h3>
        <span className={issues.length ? 'text-danger-ink' : undefined}>
          {issues.length ? 'Has problems' : 'Passed offline'}
        </span>
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-mono">{value}</dd>
          </div>
        ))}
      </dl>
      {!!issues.length && (
        <ul className="grid gap-1 text-danger-ink">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      {!!rows.length && (
        <Collapsible>
          <CollapsibleTrigger className="px-0">
            Scenes and transitions ({rows.length})
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="grid">
              {rows.map((row, index) => {
                const scene = row.scene ?? 'Saved sound';
                const from = bank && row.from ? rigName(row.from) + ' → ' : '';
                return (
                  <li
                    key={index}
                    className="min-w-0 border-t border-border py-2 break-words"
                  >
                    {bank && from + rigName(row.revision) + ' · '}
                    {scene}
                    <span className="block font-mono text-muted-foreground">
                      p95 {show(row.p95_us, micros)} · peak{' '}
                      {show(row.peak_dbfs, rigLevel)} · loudness{' '}
                      {show(row.lufs, loudness)}
                    </span>
                    <span className="block text-danger-ink">
                      {rowIssues(row, budget).join(' · ')}
                    </span>
                  </li>
                );
              })}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}

function optionTitle({ candidate, processing }: ScreenResult) {
  if (candidate === 0) return 'Current settings';
  const { nam_size, oversampling } = processing;
  return [
    'Option ' + candidate,
    nam_size != null && namSizeLabel(nam_size),
    oversampling != null && oversampling + '×',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Offline comparison of the saved rig. The parent owns the running test so it
 * can lock edits and abort. Results are dropped when `basis` changes.
 * @see docs/performance.md */
export function RigOptimise({
  basis,
  screen,
  saved,
  draft,
  stream,
  blocked,
  bankNames,
  test,
  setTest,
  cancel,
  preview,
}: {
  /** Identifies the saved rig and stream that results belong to. */
  basis: string;
  screen: Screen;
  saved: ProcessingChoice;
  draft: ProcessingChoice;
  stream?: { period_frames: number; sample_rate: number } | null;
  blocked?: string;
  bankNames?: Record<string, string>;
  test: AbortController | null;
  setTest: (test: AbortController | null) => void;
  cancel: () => void;
  preview: (choice: ProcessingChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState(false);
  const [rate, setRate] = useState(false);
  const [latest, setLatest] = useState<{ basis: string; report: Report }>();
  const report = latest?.basis === basis ? latest.report : undefined;
  const running = !!test;
  const budget = stream
    ? (stream.period_frames * 1_000_000) / stream.sample_rate
    : 0;
  const target = draft.target_frames;
  const edited = processingOf(saved) !== processingOf(draft);
  const reason =
    blocked ||
    (!stream
      ? 'Start audio to test at the active buffer.'
      : target && target !== stream.period_frames
        ? `Your target is ${target} frames and the active buffer is ${stream.period_frames}. Change it in Audio settings first, or set the target to Session.`
        : edited
          ? 'Apply or clear your processing edits first. Tests start from the saved rig.'
          : '');
  const last = report?.results.at(-1);
  const proposal =
    report?.kind === 'rig' &&
    report.ended &&
    !report.error &&
    last &&
    last.candidate > 0 &&
    !resultIssues(last, budget).length
      ? last.processing
      : undefined;
  const previewed =
    !!proposal && edited && processingOf(proposal) === processingOf(draft);
  const run = (kind: ScreenRequest['kind']) => {
    if (!stream) return;
    const controller = new AbortController();
    setTest(controller);
    void compare(
      screen,
      {
        kind,
        strategy: size && rate ? 'preserve_tone' : 'balanced',
        locks: { size, rate, buffer: true },
        target_frames: stream.period_frames,
      },
      budget,
      controller.signal,
      (next) => {
        setLatest({ basis, report: next });
        if (next.ended) setTest(null);
      },
    );
  };
  const total = report?.kind === 'rig' ? report.results[0]?.total : undefined;
  const status = report
    ? statusText(report, running, budget)
    : latest && 'The rig or audio settings changed. Test again.';
  return (
    <Collapsible
      open={open || running}
      onOpenChange={setOpen}
      className="min-w-0 border-b border-border pb-3"
    >
      <CollapsibleTrigger className="px-0">Optimise</CollapsibleTrigger>
      <CollapsibleContent className="grid gap-3 pt-1">
        <Caption>
          Test the saved rig first. If it needs more headroom, try lower
          oversampling, then Lite. Lock any setting you want to keep. The bank
          test checks saved sounds without changing them.
        </Caption>
        <div>
          {(
            [
              ['Keep A2 size', size, setSize],
              ['Keep oversampling', rate, setRate],
            ] as const
          ).map(([label, checked, change]) => (
            <div key={label} className="flex items-center justify-between">
              {label}
              <Switch
                aria-label={label}
                checked={checked}
                disabled={running}
                onCheckedChange={(next) => {
                  change(next);
                  setLatest(undefined);
                }}
              />
            </div>
          ))}
          <Caption>
            {stream && `The buffer stays at ${stream.period_frames} frames. `}
            Models and instances with their own size or rate keep it.
          </Caption>
        </div>
        <p className="rounded-lg border border-border p-3">
          <strong>Test between songs.</strong> Testing competes for the Pi’s
          processor and can interrupt the sound you are playing.
        </p>
        {!running && reason && <p>{reason}</p>}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={running || !!reason}
            onClick={() => run('rig')}
          >
            Test this rig
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={running || !!reason}
            onClick={() => run('bank')}
          >
            Test bank
          </Button>
          {running && (
            <Button size="sm" variant="outline" onClick={cancel}>
              Cancel test
            </Button>
          )}
        </div>
        {running && report && (
          <Progress
            label="Offline test"
            value={total ? (100 * report.results.length) / total : undefined}
          />
        )}
        <p role="status" className="empty:hidden">
          {status}
        </p>
        {report?.error && (
          <p role="alert" className="break-words">
            <strong>The test stopped. Nothing changed.</strong> {report.error}
          </p>
        )}
        {proposal && (
          <div className="grid justify-items-start gap-2">
            <Button
              size="sm"
              disabled={edited}
              onClick={() => preview(proposal)}
            >
              Preview in draft
            </Button>
            <Caption>
              {previewed
                ? 'Now in your draft. Choose Apply to rig to hear it.'
                : 'This fills in the settings below. The rig changes when you choose Apply to rig.'}
            </Caption>
          </div>
        )}
        {!!report?.results.length && (
          <>
            {report.results.map((result) => (
              <Result
                key={result.candidate}
                title={
                  report.kind === 'bank' ? 'Saved bank' : optionTitle(result)
                }
                result={result}
                budget={budget}
                bank={report.kind === 'bank'}
                bankNames={bankNames}
              />
            ))}
            <Caption>
              These are offline results. Xruns only show while you play, so
              check your busiest scene changes live too.
            </Caption>
          </>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
