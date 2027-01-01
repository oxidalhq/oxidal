// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useContext, useEffect, useRef, useState } from 'react';

import { ScreenAwakeContext } from '@oxidal/design-system/lib/screen-awake';
import { useNotices } from '@oxidal/design-system/notices';
import type { GaplessEntry } from '@oxidal/design-system/patterns/gapless-bank';
import { playingCue } from '@oxidal/design-system/patterns/gig-guides';
import { GigMode } from '@oxidal/design-system/patterns/gig-mode';
import {
  HEAVY_RIG,
  heavyRigTrouble,
} from '@oxidal/design-system/patterns/heavy-rig';

import {
  recallOccurrence,
  type RigAudioState,
  rigAudioState,
  type RigDocument,
  type SceneNotes,
  sceneNotes,
  type SetOrder,
  setOrder,
} from '../../api';
import { useSessionMedia } from '../../components/media/sessionMedia';
import { VenueEq } from '../../components/media/VenueEq';
import { friendlyError } from '../../lib/friendlyError';
import { leaveScreen } from '../../lib/leaveGuard';
import { useSessionState } from '../../lib/sessionState';
import { MasterSteps } from '../../MasterLevel';
import { refreshMonitorFeed, useMonitorFeed } from '../../monitorFeed';
import type { BankEntry } from '../../presetChoices';
import { requestTuner } from '../../tunerNavigation';
import { useGuitars } from '../../useGuitars';
import { readFavourites } from '../library/favourites';
import { songTrack } from '../practice/songTrack';
import type { useBankControllers } from '../rig/useBankControllers';
import { setOutputMute } from './outputMute';

export type GigSession = {
  connected: boolean;
  error: string;
  name?: string;
  document: RigDocument | null;
  onScene: (id: string) => void;
  onRig: () => void;
  onTools: () => void;
};
type Props = GigSession & {
  state: RigAudioState;
  disabled: boolean;
  controllers: ReturnType<typeof useBankControllers>;
  rows: GaplessEntry[];
  entries: BankEntry[];
  /** The bank has not arrived from the device yet. */
  reading?: boolean;
  choices: { id: string; name: string }[];
  select: (revision: string) => Promise<void>;
  onRefresh: (state: RigAudioState) => void;
};

function shift(doc: RigDocument | null, state: RigAudioState) {
  const rig = doc?.manifest.oxidal;
  if (!rig) return;
  for (const pedal of rig.lv2) {
    if (!pedal.pluginUri.startsWith('urn:oxidal:plugin:pitch#')) continue;
    const node = rig.graph.nodes.find((n) => n.instance === pedal.id);
    if (!node) continue;
    const controls = state.control?.controls.filter(
      (c) => 'node' in c.target && c.target.node === node.id,
    );
    const bypass = controls?.find((c) => c.target.kind === 'bypass');
    const read = (symbol: string) =>
      controls?.find(
        (c) => c.target.kind === 'lv2' && c.target.symbol === symbol,
      )?.value ?? pedal.controls[symbol];
    if (
      (bypass ? bypass.value >= 0.5 : node.bypassed) ||
      read('enabled') === 0 ||
      read('mix') !== 1
    )
      continue;
    const value = read('semitones');
    if (value)
      return (
        (value < 0 ? '−' : '+') +
        Math.abs(value) +
        ' semitone' +
        (Math.abs(value) === 1 ? '' : 's')
      );
  }
}

export function GigStage({
  state,
  connected,
  document: doc,
  disabled,
  name,
  error,
  controllers,
  rows,
  entries,
  reading,
  choices,
  select,
  onRefresh,
  onScene,
  onRig,
  onTools,
}: Props) {
  const setGig = useContext(ScreenAwakeContext)?.setGig;
  useEffect(() => {
    setGig?.(true);
    return () => setGig?.(false);
  }, [setGig]);
  const [full, setFull] = useSessionState('gig-detail', false);
  const { profiles } = useGuitars();
  const { snapshot, disconnected } = useMonitorFeed(full ? 250 : 1000);
  const [order, setList] = useState<SetOrder>();
  const [notice, setNotice] = useState('');
  const heavy = useNotices().find(({ id }) => id === HEAVY_RIG);
  const [sending, setSending] = useState(false);
  const [muting, setMuting] = useState(false);
  const lock = useRef(false);
  const offline = !connected || disconnected;
  const active = state.configured?.revision ?? '';
  const control = state.control;
  const scenes = control?.scenes?.scenes ?? [];
  const [personal, setPersonal] = useState<{
    preset: string;
    data: SceneNotes;
  }>();
  const notes = personal?.preset === active ? personal.data.notes : undefined;
  const hasScenes = scenes.length > 0;
  useEffect(() => {
    if (!active || offline || !hasScenes) return;
    const request = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const data = await sceneNotes(active, request.signal);
        if (!request.signal.aborted)
          setPersonal((previous) =>
            previous?.preset === active &&
            previous.data.revision === data.revision
              ? previous
              : { preset: active, data },
          );
      } catch {
        // Keep the last cue for this preset if the connection drops.
      }
      if (!request.signal.aborted) timer = window.setTimeout(refresh, 10000);
    }
    void refresh();
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [active, offline, hasScenes]);
  const current = scenes.findIndex(
    (s) => s.id === (control?.stomp_scene ?? control?.scene),
  );
  const audio = snapshot?.audio ?? state.telemetry;
  const period = state.configured?.stream?.input;
  const muted = audio?.monitoring?.output_muted;
  const peak = (channels?: { peak_dbfs: number }[]) =>
    channels?.length
      ? Math.max(-60, ...channels.map((c) => c.peak_dbfs))
      : undefined;
  const input = peak(audio?.input),
    output = peak(audio?.output);
  const temp = snapshot?.host.temperature_c;
  const midi = control?.midi;
  const online = midi?.connected || midi?.sources?.some((s) => s.connected);
  const controller =
    controllers.find((c) => c.autoScene && c.autoScene !== 'Rigs') ??
    controllers.find((c) => c.page !== 'Disconnected');
  const guitar =
    profiles && profiles !== 'unsupported'
      ? profiles.guitars.find((g) => g.id === profiles.active)?.name
      : undefined;
  const index = entries.findIndex((e) => e.revision === active);
  const author = doc?.manifest.extensions['urn:oxidal:authoring'];
  const bank = rows.map((r, i) => ({
    id: entries[i]!.revision,
    name: r.name,
    slot: String(1 + Math.floor(i / 4)) + 'ABCD'[i % 4],
    waiting: r.state === 'waiting' || r.state === 'failed',
    detail: r.reason,
  }));
  const currentSong = snapshot?.set_entry;
  const position =
    order?.entries.findIndex(
      (r) => r.entry.id === currentSong?.entry.id && r.content === active,
    ) ?? -1;
  const next = order?.entries[position + 1];
  const media = useSessionMedia();
  // A song can play a saved mix, known only once its track has been read.
  const [mixOf, setMixOf] = useState<Record<string, string>>({});
  const song = position >= 0 ? order?.entries[position] : undefined;
  const asset =
    song && (mixOf[song.entry.id] ?? song.entry.settings.track ?? undefined);
  const cued = !!asset && media.player?.track?.id === asset;
  const [stars, starred] = useState(readFavourites);
  useEffect(() => {
    if (offline) return;
    let live = true;
    function refresh() {
      starred(readFavourites());
      void setOrder().then(
        (v) => {
          if (live) setList(v);
        },
        () => {
          if (live) setList(undefined);
        },
      );
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      live = false;
      window.removeEventListener('focus', refresh);
    };
  }, [offline, currentSong?.entry.id]);
  const soundKey = active + '/' + current;
  const [lastSound, setLastSound] = useState(soundKey);
  if (lastSound !== soundKey) {
    setLastSound(soundKey);
    setNotice('');
  }
  const waiting = disabled || offline || sending;
  const blocked = waiting || !!control?.scene_transitioning;
  async function choose(id: string, source: string) {
    if (blocked || lock.current) return;
    setNotice('');
    const song =
      source === 'Set list'
        ? order?.entries.find((r) => r.entry.id === id)
        : undefined;
    const target = song?.content ?? id;
    const loaded = choices.some((c) => c.id === target);
    if (song && song.entry.preset.kind !== 'rig') {
      setNotice(song.name + ' plays from Library only');
      return;
    }
    // A song outside the bank loads here, as it does from the other set lists.
    if (!song && !loaded) {
      const row = bank.find((r) => r.id === target);
      setNotice(
        row?.detail ||
          (row?.slot ?? 'Preset') + ' is not loaded · Prepare it in Library',
      );
      return;
    }
    if (!song || !order) return select(target);
    lock.current = true;
    if (!loaded) setNotice('Loading ' + song.name + '…');
    setSending(true);
    try {
      await recallOccurrence(song.entry.id, order.revision);
      onRefresh(await rigAudioState());
      setNotice('');
    } catch (cause) {
      setNotice(friendlyError(cause, 'recall this set entry'));
    } finally {
      lock.current = false;
      setSending(false);
    }
  }
  async function pressTrack() {
    if (!song) return;
    setNotice('');
    if (cued)
      return void (await media.send({
        kind: media.player?.state === 'playing' ? 'stop' : 'play',
      }));
    try {
      const found = await songTrack(song.entry.settings);
      if (!found) return setNotice('This backing track is no longer available');
      setMixOf((known) => ({ ...known, [song.entry.id]: found }));
      if (media.player?.track?.id !== found)
        await media.send({ kind: 'cue', asset: found });
    } catch (cause) {
      setNotice(friendlyError(cause, 'cue the backing track'));
    }
  }
  async function mute(on: boolean) {
    setNotice('');
    setMuting(true);
    try {
      await setOutputMute(on);
    } catch (cause) {
      setNotice(friendlyError(cause, on ? 'mute the output' : 'unmute'));
    } finally {
      refreshMonitorFeed();
      setMuting(false);
    }
  }
  return (
    <GigMode
      full={full}
      onFull={setFull}
      offline={offline}
      disabled={blocked}
      scenesDisabled={waiting}
      name={
        name ?? choices.find((c) => c.id === active)?.name ?? 'Playing preset'
      }
      badge={
        position >= 0
          ? String(position + 1) + '/' + order?.entries.length
          : (bank[index]?.slot ?? 'Library')
      }
      status={
        notice ||
        media.refusal ||
        error ||
        (!muted && ((input ?? -60) >= 0 || (output ?? -60) >= 0)
          ? 'Clipping'
          : undefined)
      }
      trouble={heavyRigTrouble(heavy)}
      current={current}
      scenes={scenes.map((s) => ({
        title: s.name,
        cue:
          notes && Object.hasOwn(notes, s.id)
            ? notes[s.id]
            : playingCue(author?.factory_recipe, s.name),
      }))}
      onScene={(i) => {
        if (!waiting && scenes[i]) {
          setNotice('');
          onScene(scenes[i].id);
        }
      }}
      guitar={[guitar, shift(doc, state)].filter(Boolean).join(' · ')}
      role={
        position >= 0
          ? next
            ? 'Next · ' + next.name
            : 'End of set'
          : scenes.length === 4
            ? 'A–D · Scenes'
            : scenes.length
              ? scenes.length + ' scenes'
              : 'Single sound'
      }
      midi={
        !online
          ? 'MIDI disconnected'
          : controller?.autoScene?.includes('again')
            ? (controller.hint ?? controller.autoScene)
            : controller?.autoScene === 'Rigs'
              ? 'MIDI · Rigs'
              : controller?.autoScene
                ? 'MIDI · Scenes'
                : 'MIDI connected'
      }
      input={input}
      output={muted ? -60 : output}
      readings={[
        'DSP ' +
          (audio?.deadline_us
            ? Math.round((100 * audio.process_us_p95) / audio.deadline_us) + '%'
            : '—'),
        'Late ' + (audio?.deadline_misses ?? '—'),
        'XRUN ' + (audio?.xruns ?? '—'),
        period ? period.sample_rate / 1000 + ' kHz' : '—',
        period ? period.period_frames + ' × ' + period.periods : '—',
        'CPU ' + (temp == null ? '—' : Math.round(temp) + '°C'),
      ]}
      bankIndex={index}
      bankReading={reading}
      bank={bank}
      active={active}
      library={choices}
      favourites={choices.filter((c) => stars.includes('rig:' + c.id))}
      songs={
        order?.entries.map((r) => ({
          id: r.entry.id,
          name: r.name,
          detail:
            r.entry.preset.kind !== 'rig'
              ? 'Plays from Library'
              : r.entry.id === currentSong?.entry.id && r.content === active
                ? 'Playing'
                : choices.some((c) => c.id === r.content)
                  ? 'Ready'
                  : 'Sound stops while it loads',
        })) ?? []
      }
      onPreset={(id, source) => void choose(id, source)}
      onTuner={requestTuner}
      track={
        media.ready && song && asset
          ? {
              title:
                media.tracks.find((t) => t.id === song.entry.settings.track)
                  ?.title ?? song.name,
              state: !cued
                ? 'waiting'
                : media.player?.state === 'playing'
                  ? 'playing'
                  : 'cued',
              disabled: media.pending,
              onPress: () => void pressTrack(),
            }
          : undefined
      }
      sound={{
        muted: !!muted,
        busy: muting,
        onMute: (on) => void mute(on),
        eq: <VenueEq connected={!offline} gig />,
        // Offline, a revert cannot reach the device: never hold the player here.
        leaveEq: (go) => (offline ? go() : leaveScreen(go)),
        level: <MasterSteps disabled={offline} />,
      }}
      onRig={onRig}
      onTools={onTools}
    />
  );
}
