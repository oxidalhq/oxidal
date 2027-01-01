// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowsClockwise,
  CaretDown,
  DownloadSimple,
  Headphones,
  Microphone,
  PencilSimple,
  Trash,
  UploadSimple,
} from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { DialogFooter } from '@oxidal/design-system/components/dialog';
import {
  Segment,
  SegmentedControl,
} from '@oxidal/design-system/components/segmented';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@oxidal/design-system/components/select';
import { Switch } from '@oxidal/design-system/components/switch';
import { Caption, Label } from '@oxidal/design-system/components/text';
import { useRemembered } from '@oxidal/design-system/lib/use-remembered';
import { RecordDiToggle } from '@oxidal/design-system/patterns/device-flows';
import {
  type LibraryItem,
  LibraryList,
} from '@oxidal/design-system/patterns/library-list';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import {
  type CaptureJob,
  type CaptureState,
  captureState,
  libraryCatalog,
  type MediaAsset,
  playThrough,
  type ReampRequest,
  recordDi,
  rigAudioState,
  rigDocument,
  startReamp,
  stopCapture,
  wavPath,
} from '../../api';
import { deviceSentence } from '../../lib/friendlyError';
import { formatTime } from '../../lib/playerClock';
import { AuditionPanel } from './AuditionPanel';
import {
  channelsLabel,
  durationOf,
  PROTECT_REASON,
  useProtect,
  useSessionMedia,
} from './sessionMedia';
import { DeleteDialog, RenameDialog } from './TrackDialogs';
import { UploadQueue } from './UploadQueue';

/** Keeps the current or last job in view; jobs outlive a closed page. */
function useCaptureJob() {
  const [job, setJob] = useState<CaptureJob | null>(null);
  const generation = useRef(0);
  const [ready, setReady] = useState(false);
  const apply = useCallback((next: CaptureState) => {
    ++generation.current;
    setReady(true);
    setJob(next.job ?? null);
  }, []);
  useEffect(() => {
    let mounted = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      const sequence = ++generation.current;
      try {
        const next = await captureState();
        if (mounted && sequence === generation.current) apply(next);
      } catch {
        // Keep the most recent confirmed job until the device responds.
      } finally {
        pending = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [apply]);
  return { job, apply, ready };
}

const active = (job: CaptureJob | null) =>
  !!job && ['starting', 'running', 'finishing'].includes(job.phase);

/**
 * Library ▸ DI and reamps: record the raw guitar on the device, reamp a DI
 * through the rig that is playing now, and play or download the results.
 * @see docs/media.md
 */
export function DiReamps({ connected }: { connected: boolean }) {
  const media = useSessionMedia();
  const file = useRef<HTMLInputElement>(null);
  const { library, player, send, refreshLibrary } = media;
  const protect = useProtect();
  const { job, apply, ready } = useCaptureJob();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [audition, setAudition] = useState(false);
  const [reamp, setReamp] = useState<MediaAsset | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  // Favourites are kept on this browser, as the list's star promises.
  const [favourites, setFavourites] = useRemembered<string[]>(
    'oxidal.di.favourites',
    [],
  );
  const [dialog, setDialog] = useState<{
    kind: 'rename' | 'delete';
    asset: MediaAsset;
  } | null>(null);
  const assets = (library?.assets ?? []).filter(
    (asset) => asset.kind !== 'backing',
  );
  const running = active(job);
  const locked = protect || !connected || running || busy;
  const space = library?.space;
  const minutes = space
    ? Math.max(0, space.availableBytes - space.reserveBytes) / (48_000 * 4 * 60)
    : null;

  const finished = job && !running ? job.id + job.phase : null;
  useEffect(() => {
    if (finished) refreshLibrary();
  }, [finished, refreshLibrary]);

  async function act(work: () => Promise<CaptureState>, what: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      apply(await work());
    } catch (cause) {
      setError(deviceSentence(cause, what));
    } finally {
      setBusy(false);
    }
  }
  const guitar = player?.dryGuitar;
  const sounding = (id: string) =>
    (guitar?.playing && guitar.asset === id) ||
    (player?.track?.id === id && player.state === 'playing');
  async function play(asset: MediaAsset) {
    setError('');
    // A dry guitar goes through the rig, beside the player. A reamp is a
    // finished sound, so it plays as a backing track does.
    if (asset.kind === 'di') {
      await send({ kind: 'play_dry_guitar', asset: asset.id });
      return;
    }
    if (player?.track?.id !== asset.id) {
      const cued = await send({ kind: 'cue', asset: asset.id });
      if (!cued) return;
    }
    await send({ kind: 'play' });
  }

  if (audition)
    return (
      <AuditionPanel
        onClose={() => setAudition(false)}
        locked={locked}
        tracks={(library?.assets ?? [])
          .filter((asset) => asset.kind === 'backing')
          .map((asset) => ({
            id: asset.id,
            title: asset.title,
            seconds: durationOf(asset),
          }))}
      />
    );
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const items: LibraryItem[] = assets.map((asset) => {
    const cued = player?.track?.id === asset.id;
    const playing = sounding(asset.id);
    const incomplete = asset.provenance?.complete === false;
    return {
      id: asset.id,
      title: asset.title,
      caption: [
        asset.kind === 'di' ? 'DI' : 'Reamp',
        formatTime(durationOf(asset)),
        channelsLabel(asset.renders[0]?.channels ?? 1),
        incomplete ? 'Incomplete' : '',
      ]
        .filter(Boolean)
        .join(' · '),
      playable: connected && !running,
      badge:
        cued || playing
          ? { text: playing ? 'Playing' : 'Cued', tone: 'live' }
          : undefined,
      badges: incomplete ? [{ text: 'Incomplete', tone: 'warning' }] : [],
      favourite: favourites.includes(asset.id),
      facts: [
        ['Kind', asset.kind === 'di' ? 'Dry guitar (DI)' : 'Reamp'],
        ['Length', formatTime(durationOf(asset))],
        ['Channels', channelsLabel(asset.renders[0]?.channels ?? 1)],
      ],
    };
  });
  return (
    <section className="grid min-w-0 gap-3" aria-label="DI and reamps">
      {protect && <Caption>{PROTECT_REASON}</Caption>}
      <UploadQueue kind="dry" />
      <input
        ref={file}
        type="file"
        hidden
        multiple
        aria-label="Choose dry guitar files"
        accept=".wav,.mp3,audio/wav,audio/x-wav,audio/mpeg"
        onChange={(event) => {
          for (const chosen of event.target.files ?? [])
            media.queue?.add(chosen, 'dry');
          event.target.value = '';
        }}
      />
      {(running || job) && (
        <div
          className="grid min-w-0 gap-3 border-b border-border pb-3"
          aria-label="Recording"
        >
          {job && running ? (
            <JobRunning
              job={job}
              onStop={(keep) =>
                void act(() => stopCapture(keep), 'stop the recording')
              }
            />
          ) : (
            job && <JobResult job={job} />
          )}
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3 text-sm [&>svg]:size-4 [&>svg]:shrink-0"
        >
          {error}
        </p>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button
          variant="outline"
          onClick={() => setAudition(true)}
          disabled={!connected || running}
        >
          <Headphones aria-hidden="true" />
          Blind audition
        </Button>
        <Caption>
          Compare three sounds on the same dry guitar recording.
        </Caption>
      </div>
      <Caption>
        Play sends a dry guitar through your current preset. A reamp plays as
        recorded. A backing track keeps playing beside a dry guitar.
      </Caption>
      <LibraryList
        items={items}
        query={query}
        onQuery={setQuery}
        searchLabels={{
          input: 'Search DI recordings and reamps',
          clear: 'Clear DI search',
          placeholder: 'Find a recording…',
        }}
        selected={selected}
        onOpen={setSelected}
        onFavourite={(id, on) =>
          setFavourites(
            on
              ? [...new Set([...favourites, id])]
              : favourites.filter((f) => f !== id),
          )
        }
        onPlay={(id) => {
          const asset = byId.get(id);
          if (!asset) return;
          if (guitar?.playing && guitar.asset === id)
            void send({ kind: 'stop_dry_guitar' });
          else if (sounding(id)) void send({ kind: 'pause' });
          else void play(asset);
        }}
        tile={<Microphone />}
        noun={['recording', 'recordings']}
        primary={
          <>
            {!running && (
              <Button
                variant="outline"
                disabled={locked}
                onClick={() => file.current?.click()}
              >
                <UploadSimple aria-hidden="true" />
                Import dry guitar…
              </Button>
            )}
            {(!running || job?.kind === 'di') && (
              <RecordDiToggle
                recording={running}
                disabled={
                  !ready ||
                  busy ||
                  !connected ||
                  (protect && !running) ||
                  job?.phase === 'finishing'
                }
                onRecording={(on) =>
                  void act(
                    on ? recordDi : () => stopCapture(true),
                    on ? 'start recording' : 'stop the recording',
                  )
                }
              />
            )}
          </>
        }
        empty={{
          title: library
            ? 'No DI recordings or reamps yet'
            : 'Reading recordings…',
          text: library
            ? 'Record DI keeps the raw guitar, before trim, gate and effects, while you hear your current rig. Or import a dry guitar you recorded elsewhere.'
            : undefined,
        }}
        mainAction={() => ({
          label: 'Play through a preset…',
          short: 'Reamp',
          icon: <ArrowsClockwise />,
          disabled: locked,
          run: (id) => {
            const asset = byId.get(id);
            if (asset) setReamp(asset);
          },
        })}
        actions={[
          {
            label: 'Rename',
            icon: <PencilSimple />,
            disabled: locked,
            run: (id) => {
              const asset = byId.get(id);
              if (asset) setDialog({ kind: 'rename', asset });
            },
          },
          {
            label: 'Delete…',
            icon: <Trash />,
            destructive: true,
            disabled: locked,
            run: (id) => {
              const asset = byId.get(id);
              if (asset) setDialog({ kind: 'delete', asset });
            },
          },
        ]}
        detail={(item) => (
          <Button size="sm" variant="outline" asChild>
            <a href={wavPath(item.id)} download>
              <DownloadSimple aria-hidden="true" />
              Download WAV
            </a>
          </Button>
        )}
      />
      <Caption className="text-xs">
        Records your guitar before any effects, so you can hear the same riff
        through different presets.
        {minutes !== null &&
          ` Space for about ${Math.floor(minutes / 60)} h ${Math.floor(minutes % 60)} min.`}
      </Caption>
      {reamp && (
        <ReampDialog
          asset={reamp}
          onClose={() => setReamp(null)}
          onStart={async (request) => {
            apply(await startReamp(request));
          }}
        />
      )}
      {dialog?.kind === 'rename' && (
        <RenameDialog asset={dialog.asset} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteDialog asset={dialog.asset} onClose={() => setDialog(null)} />
      )}
    </section>
  );
}

function JobRunning({
  job,
  onStop,
}: {
  job: CaptureJob;
  onStop: (keep: boolean) => void;
}) {
  const elapsed = formatTime(job.frames / job.rate);
  if (job.kind === 'di')
    return (
      <div
        className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3 text-sm [&>svg]:size-4 [&>svg]:shrink-0"
        role="status"
      >
        <span>
          ● Recording {elapsed} · input peak {Math.round(job.peakDbfs)} dBFS
        </span>
      </div>
    );
  const total = formatTime((job.totalFrames ?? job.frames) / job.rate);
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3 text-sm [&>svg]:size-4 [&>svg]:shrink-0"
      role="status"
    >
      <span>
        Reamping {elapsed} / {total}
        {job.monitoring ? '' : ' · outputs muted'}
      </span>
      <Button onClick={() => onStop(true)}>Stop and keep</Button>
      <Button variant="outline" onClick={() => onStop(false)}>
        Cancel
      </Button>
    </div>
  );
}

function JobResult({ job }: { job: CaptureJob }) {
  const length = formatTime(job.frames / job.rate);
  if (job.phase === 'cancelled')
    return <Caption>Cancelled. Nothing was saved.</Caption>;
  if (job.phase === 'failed')
    return (
      <p
        role="alert"
        className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3 text-sm [&>svg]:size-4 [&>svg]:shrink-0"
      >
        {job.reason ?? 'The job failed.'}
        {job.asset ? ' Partial result kept.' : ''}
      </p>
    );
  return (
    <Caption role="status">
      “{job.title}” saved ({length}
      {job.kind === 'di' ? ', mono' : ''}){job.incomplete ? ', incomplete' : ''}
      .{job.kind === 'reamp' ? ' Your live guitar is back.' : ''}
      {job.reason ? ` ${job.reason}.` : ''}
    </Caption>
  );
}

/** The longest take that the device plays through a preset in silence. */
const SILENT_SECONDS = 20;

/** Every choice has an answer already, so Start works at once. */
export function ReampDialog({
  asset,
  onClose,
  onStart,
}: {
  asset: MediaAsset;
  onClose: () => void;
  onStart: (request: ReampRequest) => Promise<void>;
}) {
  const { player, send, refreshLibrary } = useSessionMedia();
  const channels = asset.renders[0]?.channels ?? 1;
  const length = durationOf(asset);
  const [rigs, setRigs] = useState<{ revision: string; name: string }[]>([]);
  const [chosen, setChosen] = useState('');
  const [hear, setHear] = useState(true);
  const [more, setMore] = useState(false);
  const [channel, setChannel] = useState('0');
  const [processing, setProcessing] =
    useState<ReampRequest['processing']>('current');
  const [tail, setTail] = useState('2');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let mounted = true;
    rigAudioState().then(
      async (state) => {
        const playing = state.configured?.revision;
        const ready = state.control?.prepared ?? [];
        if (!playing) return;
        // A copy keeps its own name in the library, not in its file.
        const library = await libraryCatalog().then(
          (catalog) =>
            new Map(catalog.items.map((item) => [item.id, item.name])),
          () => new Map<string, string>(),
        );
        const named = ready
          .filter((rig) => !rig.error)
          .map(({ revision, name }) => ({
            revision,
            name: library.get(revision) ?? name,
          }));
        const now = named.find((rig) => rig.revision === playing) ?? {
          // It can play without being one of the loaded presets.
          revision: playing,
          name:
            library.get(playing) ??
            (await rigDocument(playing).then(
              (rig) => rig.manifest.name,
              () => 'The preset playing now',
            )),
        };
        if (!mounted) return;
        // Silent takes read a mono recording of up to 20 seconds.
        const others = channels === 1 ? named.filter((rig) => rig !== now) : [];
        setRigs([now, ...others]);
        setChosen(playing);
      },
      // Start gives the device's own reason.
      () => {},
    );
    return () => {
      mounted = false;
    };
  }, [channels]);
  const live = !rigs.length || chosen === rigs[0]!.revision;
  const rig = rigs.find((r) => r.revision === chosen);
  const cut = !live && length > SILENT_SECONDS;
  const track = player?.state === 'playing' ? player.track?.title : null;
  const lossy = asset.provenance === null && asset.source?.lossy;
  async function start() {
    setBusy(true);
    setError('');
    try {
      if (live) {
        if (track && !(await send({ kind: 'pause' })))
          throw new Error(`Stop “${track}” first`);
        await onStart({
          source: asset.id,
          channel: Number(channel),
          processing,
          tailSeconds: Number(tail),
          monitoring: hear,
          ...(rig && { title: rig.name }),
        });
      } else {
        await playThrough({
          revision: chosen,
          recording: asset.id,
          seconds: Math.max(1, Math.min(SILENT_SECONDS, length)),
          keep: rig!.name,
        });
        refreshLibrary();
      }
      onClose();
    } catch (cause) {
      setError(deviceSentence(cause, 'play it through the preset'));
      setBusy(false);
    }
  }
  return (
    <AdjustmentDialog
      title="Play this riff through a preset"
      onCancel={onClose}
    >
      <form
        className="grid min-w-0 gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void start();
        }}
      >
        <p className="text-sm text-muted-foreground">
          {asset.title} · {formatTime(length)}
          {lossy && ' · a compressed file, so it may sound a little different'}.
          {rig && ` The result is saved as “${rig.name}”.`}
        </p>
        {rigs.length > 0 && (
          <div className="grid gap-1">
            <Label>Preset</Label>
            <Select value={chosen} onValueChange={setChosen}>
              <SelectTrigger aria-label="Preset">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {rigs.map(({ revision, name }, i) => (
                  <SelectItem key={revision} value={revision}>
                    {name + (i ? '' : ' (playing now)')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {live ? (
          <label className="flex items-center justify-between gap-4">
            <span className="grid">
              <span className="font-medium">Hear it now</span>
              <Caption as="span">
                {track && `Pauses “${track}”. `}
                Your guitar is silent until the riff ends.
              </Caption>
            </span>
            <Switch
              aria-label="Hear it now"
              checked={hear}
              onCheckedChange={setHear}
            />
          </label>
        ) : (
          <Caption>
            This runs silently in the background, so you can keep playing.
            {cut && ` It uses the first ${SILENT_SECONDS} seconds.`}
          </Caption>
        )}
        {live && (
          <div className="grid gap-4">
            <button
              type="button"
              aria-expanded={more}
              onClick={() => setMore(!more)}
              className="flex min-h-touch items-center gap-2 justify-self-start text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring"
            >
              More options
              <CaretDown
                aria-hidden
                className={
                  more
                    ? 'rotate-180 transition-transform'
                    : 'transition-transform'
                }
              />
            </button>
            {more && (
              <>
                {channels > 1 && (
                  <div className="grid gap-1">
                    <Label>Channel</Label>
                    <SegmentedControl
                      aria-label="Channel"
                      value={channel}
                      onValueChange={setChannel}
                    >
                      <Segment value="0">Left</Segment>
                      <Segment value="1">Right</Segment>
                    </SegmentedControl>
                  </div>
                )}
                <div className="grid gap-1">
                  <Label>Guitar level</Label>
                  <SegmentedControl
                    aria-label="Guitar level"
                    value={processing}
                    onValueChange={(value) =>
                      setProcessing(value as ReampRequest['processing'])
                    }
                  >
                    <Segment value="current">Like my live guitar</Segment>
                    <Segment value="none">As recorded</Segment>
                  </SegmentedControl>
                </div>
                <div className="grid gap-1">
                  <Label>Let echoes ring out for</Label>
                  <SegmentedControl
                    aria-label="Let echoes ring out for"
                    value={tail}
                    onValueChange={setTail}
                  >
                    {['0', '1', '2', '5', '10'].map((s) => (
                      <Segment key={s} value={s}>
                        {s} s
                      </Segment>
                    ))}
                  </SegmentedControl>
                </div>
              </>
            )}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy && !live ? 'Playing it silently…' : 'Start'}
          </Button>
        </DialogFooter>
      </form>
    </AdjustmentDialog>
  );
}
