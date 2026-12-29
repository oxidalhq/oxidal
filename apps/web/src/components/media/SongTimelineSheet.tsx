// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  fineTime,
  type SongChange,
  toMs,
} from '@oxidal/design-system/lib/song-changes';
import { SongTimeline } from '@oxidal/design-system/patterns/song-timeline';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import {
  type MediaAsset,
  songTimeline,
  type SongTimelineView,
  songView,
} from '../../api';
import { deviceSentence } from '../../lib/friendlyError';
import { positionAt } from '../../lib/playerClock';
import { peakStore } from '../../lib/songPeaks';
import { mixSourceOf, useProtect, useSessionMedia } from './sessionMedia';
import { blankRecipe } from './stemMix';
import {
  fromDevice,
  partName,
  type TimelineDraft,
  TimelineDraftContext,
} from './timelineDrafts';

/** Wait for the finger to rest before moving the song. */
const SEEK_AFTER = 120;

/** The shown time, smooth enough for the song to slide while it plays. */
function useSmoothPosition() {
  const { player, receivedAt, slow } = useSessionMedia();
  const playing = player?.state === 'playing';
  const [now, setNow] = useState(receivedAt);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(
      () => setNow(performance.now()),
      slow ? 1000 : 50,
    );
    return () => window.clearInterval(timer);
  }, [playing, slow]);
  return positionAt(player, receivedAt, Math.max(now, receivedAt));
}

/**
 * The cued song as clips, saved on the device a moment after every edit. The
 * device follows them, so this screen can be closed while the song plays.
 * @see docs/media.md
 */
export function SongTimelineSheet({ onClose }: { onClose: () => void }) {
  const { player, send, refusal, notice } = useSessionMedia();
  const protect = useProtect();
  const track = player?.track;
  const asset = track?.id ?? '';
  const duration = track ? track.frames / track.rate : 0;
  const drafts = useContext(TimelineDraftContext);
  const state = useSyncExternalStore(drafts.subscribe, () =>
    drafts.snapshot(asset),
  );
  const draft = typeof state === 'string' ? null : state;
  const view = draft?.view;
  useEffect(() => {
    void drafts.open(asset);
    return () => drafts.close(asset);
  }, [asset, drafts]);

  const [, redraw] = useState(0);
  const picture = useMemo(
    () =>
      track &&
      peakStore(track.id, track.rate, duration, () => redraw((n) => n + 1)),
    [track?.id, track?.rate, duration], // eslint-disable-line react-hooks/exhaustive-deps -- a new snapshot of the same track keeps its picture
  );

  const actual = useSmoothPosition();
  const [held, setHeld] = useState<number | null>(null);
  const seeking = useRef(0);
  const position = Math.min(duration, held ?? actual);
  function seek(time: number) {
    if (!track) return;
    setHeld(time);
    window.clearTimeout(seeking.current);
    seeking.current = window.setTimeout(() => {
      void send({
        kind: 'seek_to',
        frame: Math.round(toMs(time) * track.rate),
      }).finally(() => setHeld(null));
    }, SEEK_AFTER);
  }
  useEffect(() => () => window.clearTimeout(seeking.current), []);

  // The device can play the stems of a split song in place of the song.
  const [split, setSplit] = useState<Awaited<
    ReturnType<typeof songView>
  > | null>(null);
  const stems = player?.stems;
  const source = view?.source;
  useEffect(() => {
    if (stems || !source) return;
    let mounted = true;
    songView(source).then(
      (song) => mounted && setSplit(song),
      () => {},
    );
    return () => {
      mounted = false;
    };
  }, [stems, source]);
  const parts = stems?.roles.map(partName) ?? [];

  const choices = view?.presets.map((choice) => ({
    id: choice.preset.id,
    name: choice.preset.name,
    scenes: choice.scenes,
    loaded: choice.loaded,
  }));
  const rig = view?.playing ?? null;
  // A player event can clear the warning before the banner expires, or keep
  // it active after that. A timeline read may describe an earlier play.
  const warning = player?.notice === null ? null : player?.notice || notice;
  const alerts = [...new Set([refusal, warning])]
    .filter(Boolean)
    .map((line) => (
      <p key={line} role="alert" className="text-sm">
        {line}
      </p>
    ));
  return (
    <AdjustmentDialog
      title={track?.title ?? 'Song timeline'}
      onCancel={onClose}
      sideSheet
      className="min-[600px]:max-w-[calc(100vw-2rem)] lg:w-[min(84rem,100vw)] lg:max-w-none"
    >
      {!draft || !view || !track || !choices || !picture ? (
        <div className="grid gap-3">
          {alerts}
          {typeof state === 'string' ? (
            <>
              <p role="alert">{state}</p>
              <Button variant="outline" onClick={() => void drafts.open(asset)}>
                Retry opening
              </Button>
            </>
          ) : (
            <p role="status">Opening the timeline…</p>
          )}
        </div>
      ) : !choices.length ? (
        <>
          {alerts}
          {draft.status === 'failed' ? (
            <TimelineRecovery draft={draft} />
          ) : (
            <div className="grid justify-items-start gap-3">
              <p>Start a preset in the Rig to use it in this song.</p>
              <Button
                variant="outline"
                disabled={draft.status === 'pending'}
                onClick={() => void drafts.open(asset)}
              >
                Reload presets
              </Button>
            </div>
          )}
        </>
      ) : (
        <SongTimeline
          key={draft.generation}
          duration={duration}
          position={position}
          // A new function each time a piece of the picture arrives.
          peaks={(from, to, count) => picture.peaks(from, to, count)}
          changes={draft.changes}
          onChanges={(next) => drafts.edit(view.source, next, draft.following)}
          presets={choices}
          parts={parts}
          following={draft.following}
          onFollowing={(on) => drafts.edit(view.source, draft.changes, on)}
          onSeek={seek}
          playing={player.state === 'playing'}
          onPlaying={(on) => void send({ kind: on ? 'play' : 'pause' })}
          rig={{
            preset: rig?.preset ?? choices[0]!.id,
            scene: rig?.scene ?? '',
          }}
          playbackWarning={warning || undefined}
          draft={draft.status === 'pending' || draft.status === 'failed'}
          recovery={
            draft.status === 'failed' && <TimelineRecovery draft={draft} />
          }
          status={
            <>
              {refusal && refusal !== warning && (
                <p role="alert" className="text-sm">
                  {refusal}
                </p>
              )}
              {draft.status !== 'failed' && (
                <TimelineSaveStatus asset={asset} />
              )}
              {protect && (
                <p className="text-sm">
                  Protect is on. The song follows its timeline, but edits are
                  not saved.
                </p>
              )}
              {!stems && !!split?.splits.length && (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  This plays the finished song. Play its stems to make room for
                  your part.
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void playStems()}
                  >
                    Play its stems
                  </Button>
                </div>
              )}
            </>
          }
        />
      )}
    </AdjustmentDialog>
  );

  async function playStems() {
    // Six stems keep the guitar apart, so prefer them.
    const found =
      split?.splits.find((s) => s.mode === 'six') ?? split?.splits.at(-1);
    if (!found || !view) return;
    const recipe =
      split?.mixes.find((mix) => mix.split === found.id)?.recipe ??
      blankRecipe(found.mode);
    await send({
      kind: 'cue_stems',
      source: view.source,
      split: found.id,
      recipe,
    });
  }
}

/** Keep the result beside the Timeline button even after the sheet closes. */
export function TimelineSaveStatus({
  asset,
  track,
  compact = false,
}: {
  asset: string;
  track?: MediaAsset;
  compact?: boolean;
}) {
  const source = (track && mixSourceOf(track)) ?? asset;
  const drafts = useContext(TimelineDraftContext);
  const status = useSyncExternalStore(drafts.subscribe, () =>
    drafts.status(source),
  );
  if (status === undefined) return null;
  if (compact) {
    if (typeof status === 'number') return null;
    return (
      <span
        role={status === 'failed' ? 'alert' : 'status'}
        className="text-xs font-semibold"
      >
        {status === 'failed'
          ? 'Timeline not saved. Tap to open.'
          : 'Saving timeline…'}
      </span>
    );
  }
  return (
    <p
      role={status === 'failed' ? 'alert' : 'status'}
      className="w-full text-sm"
    >
      {status === 'failed'
        ? 'Timeline not saved. Open Timeline to recover your draft in this tab.'
        : status === 'pending'
          ? 'Saving timeline…'
          : `Timeline saved as revision ${status}.`}
    </p>
  );
}

function TimelineRecovery({ draft }: { draft: TimelineDraft }) {
  const drafts = useContext(TimelineDraftContext);
  const [device, setDevice] = useState<SongTimelineView | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const revision = device?.timeline.revision;
  const changed =
    revision !== undefined && revision !== draft.view.timeline.revision;

  async function compare(discardRevision?: number) {
    setReading(true);
    setError('');
    setDevice(null);
    try {
      const latest = await songTimeline(draft.view.source);
      if (latest.source !== draft.view.source)
        throw new Error('The device returned a different song');
      if (discardRevision !== undefined) {
        if (latest.timeline.revision === discardRevision) {
          drafts.discard(draft, latest);
          return;
        }
        setError(
          'The song changed again. Compare the new revision before discarding your draft.',
        );
      }
      setDevice(latest);
    } catch (cause) {
      setError(deviceSentence(cause, 'read the saved timeline'));
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="grid gap-2 text-sm">
      <p role="alert">{draft.error}</p>
      <p>
        Your draft stays in this tab. Further edits stay here until you save.
      </p>
      <div className="flex flex-wrap gap-2">
        {!changed && (
          <Button size="sm" onClick={() => drafts.retry(draft)}>
            Retry save
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={reading}
          onClick={() => void compare()}
        >
          {device ? 'Compare again' : 'Compare with device'}
        </Button>
      </div>
      {reading && <p role="status">Reading the saved timeline…</p>}
      {error && <p role="alert">{error}</p>}
      {device && (
        <>
          <div className="grid max-h-[35dvh] gap-3 overflow-y-auto sm:grid-cols-2">
            <TimelineSummary
              title={`Your draft from revision ${draft.view.timeline.revision}`}
              view={draft.view}
              changes={draft.changes}
              following={draft.following}
            />
            <TimelineSummary
              title={`Device revision ${revision}`}
              view={device}
              changes={device.timeline.changes.map(fromDevice)}
              following={device.timeline.following}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => void compare(device.timeline.revision)}
            >
              Discard draft and reload
            </Button>
            {changed && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => drafts.retry(draft, revision)}
              >
                Replace revision {revision} with my draft
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function TimelineSummary({
  title,
  view,
  changes,
  following,
}: {
  title: string;
  view: SongTimelineView;
  changes: SongChange[];
  following: boolean;
}) {
  return (
    <section aria-label={title} className="min-w-0 wrap-anywhere">
      <strong>{title}</strong>
      <p>Follow {following ? 'on' : 'off'}</p>
      {!changes.length && <p>No clips</p>}
      <ol>
        {changes.map((change) => {
          const choice = view.presets.find(
            (p) => p.preset.id === change.preset,
          );
          const scene = choice?.scenes.find((s) => s.id === change.scene);
          const parts = Object.entries(change.room).map(([part, level]) =>
            level === 'mute' ? `${part} muted` : `${part} ${level} dB`,
          );
          return (
            <li key={change.id}>
              {[
                fineTime(change.at),
                change.rest && 'Rest',
                choice?.preset.name ?? change.preset,
                scene?.name ?? change.scene,
                change.morphTarget &&
                  `Morph to ${choice?.scenes.find((s) => s.id === change.morphTarget)?.name ?? change.morphTarget}`,
                ...parts,
                change.fade ? `Fade ${change.fade} s` : 'Quick',
              ]
                .filter(Boolean)
                .join(' · ')}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
