// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { type SongChange, toMs } from '@oxidal/design-system/lib/song-changes';
import { SongTimeline } from '@oxidal/design-system/patterns/song-timeline';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import { songTimeline, type SongTimelineView, songView } from '../../api';
import { deviceSentence } from '../../lib/friendlyError';
import { positionAt } from '../../lib/playerClock';
import { peakStore } from '../../lib/songPeaks';
import { useProtect, useSessionMedia } from './sessionMedia';
import { blankRecipe } from './stemMix';

type DeviceChange = SongTimelineView['timeline']['changes'][number];
type Role = DeviceChange['room'][number]['role'];

/** Wait for the end of a drag before saving. */
const SAVE_AFTER = 400;
/** Wait for the finger to rest before moving the song. */
const SEEK_AFTER = 120;

const partName = (role: Role) => role[0]!.toUpperCase() + role.slice(1);

const fromDevice = (change: DeviceChange): SongChange => ({
  id: change.id,
  at: change.atMs / 1000,
  preset: change.preset.id,
  scene: change.scene ?? '',
  room: Object.fromEntries(
    change.room.map(({ role, db }) => [partName(role), db ?? 'mute']),
  ),
  rest: change.rest,
  fade: change.fadeMs / 1000,
});

function toDevice(change: SongChange, view: SongTimelineView): DeviceChange {
  const choice = view.presets.find((p) => p.preset.id === change.preset);
  if (!choice) throw new Error('That preset is no longer loaded');
  return {
    id: change.id,
    atMs: Math.round(change.at * 1000),
    preset: choice.preset,
    scene: change.scene || null,
    room: Object.entries(change.room).map(([part, level]) => ({
      role: part.toLowerCase() as Role,
      db: level === 'mute' ? null : level,
    })),
    rest: change.rest,
    fadeMs: Math.round(change.fade * 1000),
  };
}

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
  const { player, send, refusal } = useSessionMedia();
  const protect = useProtect();
  const track = player?.track;
  const asset = track?.id ?? '';
  const duration = track ? track.frames / track.rate : 0;
  const [view, setView] = useState<SongTimelineView | null>(null);
  const [changes, setChanges] = useState<SongChange[]>([]);
  const [following, setFollowing] = useState(true);
  const [error, setError] = useState('');

  const show = useCallback((next: SongTimelineView) => {
    setView(next);
    setChanges(next.timeline.changes.map(fromDevice));
    // A new timeline is on as soon as it has something to follow.
    setFollowing(!next.timeline.changes.length || next.timeline.following);
  }, []);
  const load = useCallback(async () => {
    try {
      show(await songTimeline(asset));
      setError('');
    } catch (cause) {
      setError(deviceSentence(cause, 'open the timeline'));
    }
  }, [asset, show]);
  useEffect(() => {
    let mounted = true;
    songTimeline(asset).then(
      (next) => mounted && show(next),
      (cause: unknown) =>
        mounted && setError(deviceSentence(cause, 'open the timeline')),
    );
    return () => {
      mounted = false;
    };
  }, [asset, show]);

  // One save at a time; the newest edit waits for the one before it.
  const latest = useRef<SongTimelineView | null>(null);
  useEffect(() => {
    latest.current = view;
  }, [view]);
  const edit = useRef<{ changes: SongChange[]; following: boolean } | null>(
    null,
  );
  const timer = useRef(0);
  const saving = useRef(false);
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (saving.current) return;
    saving.current = true;
    while (edit.current && latest.current) {
      const now = edit.current;
      const known = latest.current;
      edit.current = null;
      try {
        const next = await songTimeline(known.source, {
          expected: known.timeline.revision,
          following: now.following,
          changes: now.changes.map((change) => toDevice(change, known)),
        });
        latest.current = next;
        setView(next);
        setError('');
      } catch (cause) {
        setError(deviceSentence(cause, 'save the timeline'));
        break;
      }
    }
    saving.current = false;
  }, []);
  // Closing the editor keeps the last edit.
  useEffect(() => () => void flush(), [flush]);
  function change(next: SongChange[], follow = following) {
    setChanges(next);
    setFollowing(follow);
    edit.current = { changes: next, following: follow };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), SAVE_AFTER);
  }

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
  const status = [error, refusal, view?.notice].filter(Boolean).map((line) => (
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
      {!view || !track || !choices || !picture ? (
        <div className="grid gap-3">
          {status.length ? status : <p role="status">Opening the timeline…</p>}
        </div>
      ) : !choices.length ? (
        <p>Start a preset in the Rig, then come back to use it in this song.</p>
      ) : (
        <SongTimeline
          duration={duration}
          position={position}
          // A new function each time a piece of the picture arrives.
          peaks={(from, to, count) => picture.peaks(from, to, count)}
          changes={changes}
          onChanges={(next) => change(next)}
          presets={choices}
          parts={parts}
          following={following}
          onFollowing={(on) => change(changes, on)}
          onSeek={seek}
          playing={player.state === 'playing'}
          onPlaying={(on) => void send({ kind: on ? 'play' : 'pause' })}
          rig={{
            preset: rig?.preset ?? choices[0]!.id,
            scene: rig?.scene ?? '',
          }}
          status={
            <>
              {status}
              {error && (
                <Button
                  size="sm"
                  variant="outline"
                  className="self-start justify-self-start"
                  onClick={() => void load()}
                >
                  Reload the timeline
                </Button>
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
