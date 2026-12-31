// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { DownloadSimple, UploadSimple } from '@phosphor-icons/react';
import { type ReactNode, useRef } from 'react';

import { Button } from '../components/ui/button';
import { ActionRow } from '../components/ui/form-layout';
import { Progress } from '../components/ui/states';
import { Switch } from '../components/ui/switch';
import { Caption } from '../components/ui/text';
import { SettingGroup, SettingNotice, SettingRow } from './settings-page';

/** What a backup would hold now, in words such as "880 MB". */
export interface BackupSize {
  library: string;
  /** Unset when there are no recordings to save. */
  recordings?: { count: number; size: string };
}

/** One kind of thing in the backup, such as presets. */
export interface LoadCount {
  label: string;
  add: number;
  here: number;
}
/** Settings that are joined, such as the MIDI map. */
export interface LoadSettings {
  label: string;
  add: number;
  kept: number;
}

export interface LoadReview {
  /** "Saved 30 December 2026 by Oxidal 1.0.0". */
  made: string;
  counts: LoadCount[];
  settings: LoadSettings[];
  /** The set list comes over as it is, because none was made here. */
  wholeSetList: boolean;
  problems: { name: string; reason: string }[];
  problemCount: number;
  /** Space the new things take, such as "2.8 GB". Unset for settings only. */
  size?: string;
  /** False when everything in the backup is already here. */
  changes: boolean;
}

export type LibraryLoad =
  | { phase: 'sending' | 'paused' | 'checking'; name: string; percent: number }
  /** Another screen sends it, or did until it was closed. */
  | { phase: 'elsewhere'; name: string; percent: number }
  | { phase: 'ready'; name: string; review: LoadReview }
  | { phase: 'adding'; name: string }
  | { phase: 'done'; name: string }
  | { phase: 'refused'; name: string; reason: string };

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** A label inside a sentence: "Set list" becomes "set list", "MIDI map" stays. */
const inSentence = (label: string) =>
  /^[A-Z][a-z]/.test(label) ? label[0]!.toLowerCase() + label.slice(1) : label;

function Review({ review }: { review: LoadReview }) {
  const kept = review.settings.filter((line) => line.kept > 0);
  const joined = review.settings.filter((line) => line.add > 0);
  const hidden = review.problemCount - review.problems.length;
  return (
    <div className="grid min-w-0 gap-3 text-sm">
      <Caption className="text-xs">{review.made}</Caption>
      <table className="w-full max-w-md border-collapse text-left tabular-nums">
        <caption className="sr-only">What this backup would add</caption>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="py-1 font-normal">
              In the backup
            </th>
            <th scope="col" className="py-1 pl-3 text-right font-normal">
              New
            </th>
            <th scope="col" className="py-1 pl-3 text-right font-normal">
              Already here
            </th>
          </tr>
        </thead>
        <tbody>
          {review.counts.map((line) => (
            <tr key={line.label}>
              <th scope="row" className="py-1 font-medium">
                {line.label}
              </th>
              <td className="py-1 pl-3 text-right">{line.add}</td>
              <td className="py-1 pl-3 text-right text-muted-foreground">
                {line.here}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {joined.length > 0 && (
        <p className="m-0 text-pretty">
          Also adds: {joined.map((line) => inSentence(line.label)).join(', ')}.{' '}
          {review.wholeSetList
            ? 'The set list comes over as it was, because you have not made one here.'
            : 'New set list entries go after yours.'}
        </p>
      )}
      {kept.length > 0 && (
        <p className="m-0 text-pretty">
          Different here, so yours stays:{' '}
          {kept
            .map((line) => `${inSentence(line.label)} (${line.kept})`)
            .join(', ')}
          .
        </p>
      )}
      {review.problemCount > 0 && (
        <div className="grid min-w-0 gap-1">
          <p className="m-0 font-medium">
            {plural(review.problemCount, 'file', 'files')} cannot be used. The
            rest still loads.
          </p>
          <ul className="m-0 grid max-h-40 gap-1 overflow-y-auto pl-4 text-xs">
            {review.problems.map((problem) => (
              <li key={problem.name} className="wrap-anywhere">
                {problem.name}: {problem.reason}
              </li>
            ))}
            {hidden > 0 && <li>and {hidden} more</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

const TITLES: Record<LibraryLoad['phase'], string> = {
  sending: 'Sending the backup',
  paused: 'Paused: connection lost',
  elsewhere: 'Another screen is sending a backup',
  checking: 'Checking the backup',
  ready: 'Ready to add',
  adding: 'Adding to your library',
  done: 'Backup loaded',
  refused: 'This backup was not loaded',
};

function caption(load: LibraryLoad): ReactNode {
  switch (load.phase) {
    case 'sending':
      return `${load.name}. Keep this screen open until it has arrived. Nothing changes yet.`;
    case 'paused':
      return `${load.name}. It carries on from here when the connection is back.`;
    case 'elsewhere':
      return `${load.name}. If that screen was closed, choose the same file here to carry on.`;
    case 'checking':
      return `${load.name}. You can leave this page. Nothing changes until you agree.`;
    case 'ready':
      return `${load.name}. Nothing you have here is replaced or removed.`;
    case 'adding':
      return `${load.name}. If the power goes, Oxidal finishes this the next time it starts.`;
    case 'done':
      return `${load.name}. Your sound did not change. The new presets are in Library.`;
    case 'refused':
      return `${load.name}. ${load.reason}`;
  }
}

function LoadProgress({
  load,
  busy,
  onChoose,
  onAdd,
  onCancel,
  onClose,
}: {
  load: LibraryLoad;
  busy: boolean;
  onChoose: () => void;
  onAdd: () => void;
  onCancel: () => void;
  onClose: () => void;
}) {
  const over = load.phase === 'done' || load.phase === 'refused';
  const nothing = load.phase === 'ready' && !load.review.changes;
  return (
    <SettingRow
      stacked
      label={
        <span role={load.phase === 'refused' ? 'alert' : 'status'}>
          {nothing ? 'Everything is already here' : TITLES[load.phase]}
        </span>
      }
      caption={caption(load)}
    >
      <div className="grid w-full min-w-0 gap-3">
        {'percent' in load && (
          <div className="flex max-w-md items-center gap-3">
            <Progress value={load.percent} label={TITLES[load.phase]} />
            <span className="w-10 shrink-0 text-right text-xs tabular-nums">
              {load.percent}%
            </span>
          </div>
        )}
        {load.phase === 'adding' && (
          <Progress label={TITLES.adding} className="max-w-md" />
        )}
        {load.phase === 'ready' && <Review review={load.review} />}
        {load.phase !== 'adding' && (
          <ActionRow>
            {load.phase === 'ready' && !nothing && (
              <Button onClick={onAdd} disabled={busy}>
                {load.review.size
                  ? `Add ${load.review.size} to this Oxidal`
                  : 'Add to this Oxidal'}
              </Button>
            )}
            {load.phase === 'elsewhere' && (
              <Button onClick={onChoose} disabled={busy}>
                Choose the file again…
              </Button>
            )}
            <Button
              variant="outline"
              onClick={over || nothing ? onClose : onCancel}
              disabled={busy}
            >
              {over || nothing ? 'Close' : 'Cancel'}
            </Button>
          </ActionRow>
        )}
      </div>
    </SettingRow>
  );
}

/**
 * Settings, Maintenance: save the library as one file, and load such a file.
 * Loading only ever adds. It shows what is new, what is already here and what
 * cannot be used, and waits for the player before anything changes.
 */
export function LibraryBackup({
  size,
  recordings,
  onRecordings,
  href,
  load,
  notice,
  loadDisabled = false,
  busy = false,
  onFile,
  onAdd,
  onCancel,
  onClose,
}: {
  size: BackupSize | null;
  recordings: boolean;
  onRecordings: (on: boolean) => void;
  /** The download, for the chosen contents. Unset while it is unavailable. */
  href?: string;
  load: LibraryLoad | null;
  /** Why loading or saving is unavailable, or what failed. */
  notice?: { tone: 'info' | 'error'; text: string; action?: ReactNode };
  loadDisabled?: boolean;
  busy?: boolean;
  onFile: (file: File) => void;
  onAdd: () => void;
  onCancel: () => void;
  onClose: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const saved = size?.recordings;
  return (
    <SettingGroup title="Backup">
      <SettingRow
        label="Recordings and stems"
        caption={
          !size
            ? 'Measuring your library…'
            : saved
              ? `${plural(saved.count, 'recording', 'recordings')}, ${saved.size}. Without them the file is ${size.library}.`
              : 'None on this Oxidal.'
        }
      >
        <Switch
          aria-label="Save recordings and stems too"
          checked={recordings && Boolean(saved)}
          disabled={!saved}
          onCheckedChange={onRecordings}
        />
      </SettingRow>
      <SettingRow
        label="Save a backup"
        caption="Presets, NAM and IR files, set list, chord sheets, MIDI maps and settings in one file. Your TONE3000 sign-in and assistant keys are never in it."
      >
        {href ? (
          <Button size="sm" variant="outline" asChild>
            <a href={href} download>
              <DownloadSimple aria-hidden="true" />
              Download backup
            </a>
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled>
            <DownloadSimple aria-hidden="true" />
            Download backup
          </Button>
        )}
      </SettingRow>
      <input
        ref={file}
        type="file"
        hidden
        aria-label="Choose an Oxidal backup"
        accept=".tar,application/x-tar"
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          if (chosen) onFile(chosen);
          event.target.value = '';
        }}
      />
      {load ? (
        <LoadProgress
          load={load}
          busy={busy}
          onChoose={() => file.current?.click()}
          onAdd={onAdd}
          onCancel={onCancel}
          onClose={onClose}
        />
      ) : (
        <SettingRow
          label="Load a backup"
          caption="Adds what is missing here. You see the list before anything changes."
        >
          <Button
            size="sm"
            variant="outline"
            disabled={loadDisabled || busy}
            onClick={() => file.current?.click()}
          >
            <UploadSimple aria-hidden="true" />
            Choose a backup…
          </Button>
        </SettingRow>
      )}
      {notice && (
        <SettingNotice tone={notice.tone} action={notice.action}>
          {notice.text}
        </SettingNotice>
      )}
    </SettingGroup>
  );
}
