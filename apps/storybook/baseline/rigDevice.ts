// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { HARBOUR_LIGHTS_CHORDPRO } from '../../../packages/ui/src/screens/songs.fixtures';
import demo from './parallel-echo.json';

const RIGS = '/api/v1/presets/rigs';
const rigPath = (revision: string) => RIGS + '/' + revision;
const FIRST = demo.responses['/api/v1/rig-audio'].configured.revision;

/** A chain of echoes, one after another, with two scenes. */
function chainPreset(revision: string, name: string, count: number) {
  const ids = Array.from({ length: count }, (_, i) => 'echo-' + (i + 1));
  const path = ['in', ...ids, 'out'];
  const scene = (id: string, name: string, time: number) => ({
    id,
    name,

    gains: [],
    controls: ids.map((node) => ({ node, symbol: 'time', value: time })),
  });
  const scenes = {
    fade_ms: 20,
    initial_scene: 'clean',
    scenes: [scene('clean', 'Clean', 375), scene('lead', 'Lead', 610)],
  };
  const id = revision.slice(0, 8) + '-0000-4000-8000-000000000000';
  return {
    summary: {
      ...demo.responses[RIGS].presets[0]!,
      revision,
      id,
      name,
      lv2_instances: count,
      topology: 'serial',
      scenes: ['Clean', 'Lead'],
    },
    document: {
      revision,
      manifest: {
        format: 'oxidal.preset',
        formatVersion: 1,
        id,
        name,
        tone3000: { instances: [] },
        oxidal: {
          graph: {
            nodes: path.map((id) => ({
              id,
              kind: id === 'in' ? 'input' : id === 'out' ? 'output' : 'lv2',
              audioInputs: id === 'in' ? 0 : 2,
              audioOutputs: id === 'out' ? 0 : 2,
              ...(ids.includes(id) ? { instance: id, bypassed: false } : {}),
            })),
            edges: path.slice(1).flatMap((node, i) =>
              [0, 1].map((port) => ({
                from: { node: path[i], port },
                to: { node, port },
              })),
            ),
          },
          lv2: ids.map((id) => ({
            id,
            pluginUri: 'urn:oxidal:plugin:echo#stereo',
            controls: { time: 375 },
            assets: [],
            requiredFeatures: [],
          })),
          recall: { tails: 'cut' },
        },
        resources: [],
        extensions: {
          'urn:oxidal:authoring': {
            draft: false,
            labels: Object.fromEntries(
              ids.map((id, i) => [id, `Echo ${i + 1}`]),
            ),
            origin: 'mine',
          },
        },
        requiredExtensions: [],
      },
    },
    control: {
      scenes,
      scene: 'clean',
      controls: ids.map((node) => ({
        ...demo.responses['/api/v1/rig-audio'].control.controls[0]!,
        per_scene: true,
        target: { kind: 'lv2', node, symbol: 'time' },
      })),
    },
  };
}
const others = [
  chainPreset('a'.repeat(64), 'One Echo', 1),
  chainPreset('b'.repeat(64), 'Ten Echoes', 10),
];

/** One set list song with everything, one with a preset only. */
function songDevice(
  replies: Record<string, unknown>,
  play: (revision: string) => void,
) {
  const RATE = 48000;
  const frames = RATE * 164;
  const entry = (id: string, content: string, name: string, settings = {}) => ({
    entry: { id, preset: { kind: 'rig', id: content }, settings },
    content,
    name,
  });
  const entries = [
    entry('song-1', others[1]!.summary.revision, others[1]!.summary.name, {
      track: 'harbour-track',
      sheet: 'harbour',
    }),
    entry('song-2', others[0]!.summary.revision, others[0]!.summary.name),
  ];
  const sheet = {
    id: 'harbour',
    revision: 'sheet-1',
    title: 'Harbour Lights',
    format: 'chordpro',
    source: HARBOUR_LIGHTS_CHORDPRO,
  };
  replies['/api/v1/presets/set-list'] = { revision: 'set-1', entries };
  replies['/api/v1/media/sheets'] = {
    registry_revision: 'sheets-1',
    sheets: [
      {
        id: sheet.id,
        revision: sheet.revision,
        title: sheet.title,
        format: sheet.format,
      },
    ],
  };
  replies['/api/v1/media/sheets/harbour'] = sheet;
  replies['/api/v1/media/assets/harbour-track/timing'] = null;
  const file = { channels: 2, frames, rate: RATE, sha256: 'x' };
  replies['/api/v1/media'] = {
    ...demo.responses['/api/v1/media'],
    assets: [
      {
        id: 'harbour-track',
        title: 'Harbour Lights',
        kind: 'backing',
        schema: 1,
        created_at: '2026-01-01T00:00:00Z',
        playback: { trim_db: 0 },
        source: {
          ...file,
          bytes: 8_700_000,
          codec: 'mp3',
          container: 'mp3',
          file: 'original.mp3',
          lossy: true,
        },
        renders: [
          {
            ...file,
            file: 'play-48000.f32',
            loudness_lufs: -18,
            peak_dbfs: -1,
          },
        ],
      },
    ],
  };
  const tempo = { revision: 1, source: 'preset', bpm: 120 };
  const metronome = {
    revision: 1,
    on: true,
    follows_tempo: true,
    settings: {
      bpm_tenths: 1200,
      beats: 4,
      unit: 4,
      accents: ['strong', ...Array<string>(15).fill('normal')],
      subdivision: 'none',
      swing_percent: 50,
      sound: 'beep',
      level_db: -12,
      side: 'both',
      visual_only: false,
      count_in_bars: 1,
    },
  };
  const monitor = {
    ...demo.responses['/api/v1/monitor'],
    tempo,
    metronome,
  };
  replies['/api/v1/monitor'] = monitor;
  const player = {
    state: 'empty',
    frame: 0,
    repeat: false,
    levelDb: -6,
    order: ['harbour-track'],
    revision: 1,
    underruns: 0,
    track: null as unknown,
    range: null,
    stems: null,
  };
  const post = (
    path: string,
    body: { kind?: string; bpm?: number; command?: { kind: string } },
  ) => {
    const recalled = entries.find(({ entry }) =>
      path.endsWith(`/set-list/${entry.id}/recall`),
    );
    if (recalled) {
      play(recalled.content);
      Object.assign(monitor, {
        set_entry: recalled,
        preset: recalled.entry.preset,
      });
      return {};
    }
    if (path === '/api/v1/tempo') {
      if (body.kind === 'set') {
        Object.assign(tempo, { source: 'tap', bpm: body.bpm });
        metronome.settings.bpm_tenths = body.bpm! * 10;
      }
      tempo.revision++;
      return tempo;
    }
    if (path === '/api/v1/metronome') {
      metronome.on = body.kind === 'start';
      metronome.revision++;
      return metronome;
    }
    if (path === '/api/v1/player/commands') {
      const { kind } = body.command!;
      if (kind === 'cue')
        player.track = {
          id: 'harbour-track',
          title: 'Harbour Lights',
          frames,
          rate: RATE,
          channels: 2,
          trimDb: 0,
        };
      if (kind === 'clear') player.track = null;
      const state = (
        {
          cue: 'ready',
          play: 'playing',
          pause: 'paused',
          stop: 'ready',
          clear: 'empty',
        } as Record<string, string>
      )[kind];
      if (state) player.state = state;
      player.revision++;
      return player;
    }
    return undefined;
  };
  return { player, post };
}

/** Mount the shipping app. Only its device transport is simulated. */
export function simulator({
  loaded = true,
  hash = '#rig',
  songs = false,
}: {
  /** Every preset is ready, so changing to one is gapless. */
  loaded?: boolean;
  hash?: string;
  /** A set list, a backing track and a chord sheet to practise with. */
  songs?: boolean;
} = {}) {
  const previous = window.EventSource;
  const fetch = window.fetch;
  const replies: Record<string, unknown> = structuredClone(demo.responses);
  const rig = structuredClone(demo.responses['/api/v1/rig-audio']);
  replies['/api/v1/rig-audio'] = rig;
  const first = structuredClone(rig.control);
  const catalog = structuredClone(demo.responses['/api/v1/presets/catalog']);
  const library = structuredClone(demo.responses[RIGS]) as {
    presets: { revision: string; name: string }[];
  };
  for (const { summary, document } of others) {
    const { revision, name } = summary;
    library.presets.push(summary);
    catalog.items.push({
      ...catalog.items[0]!,
      id: revision,
      name,
      source_name: name,
    });
    replies[rigPath(revision)] = document;
    replies[rigPath(revision) + '/notes'] = { revision: '', notes: [] };
  }
  replies[RIGS] = library;
  replies['/api/v1/presets/catalog'] = catalog;
  /** When every preset is loaded, changing to one is gapless. */
  const play = (revision: string) => {
    const next = others.find((o) => o.summary.revision === revision);
    rig.configured.revision = revision;
    Object.assign(rig, {
      control: {
        ...first,
        ...next?.control,
        session: crypto.randomUUID(),
        source_revision: revision,
        prepared: library.presets
          .filter((p) => loaded && p.revision !== revision)
          .map((p) => ({
            revision: p.revision,
            name: p.name,
            modified: false,
          })),
      },
    });
  };
  play(FIRST);
  const song = songs ? songDevice(replies, play) : null;
  const streams = new Set<EventTarget>();
  const publish = () => {
    for (const stream of streams)
      stream.dispatchEvent(
        new MessageEvent('player', { data: JSON.stringify(song!.player) }),
      );
  };
  class Events extends EventTarget {
    send = () =>
      this.dispatchEvent(
        new MessageEvent('state', { data: JSON.stringify(demo.snapshot) }),
      );
    timer = setTimeout(() => {
      this.dispatchEvent(new Event('open'));
      this.send();
      streams.add(this);
      if (song) publish();
    }, 0);
    // A connected device keeps reporting.
    beat = setInterval(this.send, 1000);
    close() {
      streams.delete(this);
      clearTimeout(this.timer);
      clearInterval(this.beat);
    }
  }
  window.EventSource = Events as unknown as typeof EventSource;
  window.fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      location.href,
    );
    if (!url.pathname.startsWith('/api/')) return fetch(input, init);
    const path = url.pathname;
    const method =
      init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (song && method === 'POST' && typeof init?.body === 'string') {
      const reply = song.post(path, JSON.parse(init.body));
      if (reply !== undefined) {
        publish();
        return Response.json(reply);
      }
    }
    if (
      path === '/api/v1/rig-audio' &&
      method === 'POST' &&
      typeof init?.body === 'string'
    ) {
      const { action } = JSON.parse(init.body);
      if (action.kind === 'stop') {
        Object.assign(rig, { phase: 'stopped', device_owned: false });
        rig.revision++;
        return Response.json(rig);
      }
      if (action.kind === 'start') {
        const { revision } = action.settings;
        rig.configured.revision = revision;
        Object.assign(rig, { phase: 'starting', control: null });
        rig.revision++;
        setTimeout(() => {
          Object.assign(rig, { phase: 'running', device_owned: true });
          rig.revision++;
          play(revision);
        }, 1200);
        return Response.json(rig);
      }
      if (action.kind === 'switch') {
        play(action.command.revision);
        return Response.json(rig);
      }
      if (action.kind === 'scene') {
        Object.assign(rig.control, { scene: action.command.scene });
        rig.control.revision++;
        return Response.json(rig);
      }
      if (action.kind === 'control') {
        const change = action.command;
        const item = rig.control.controls.find(
          (c) =>
            c.target.node === change.target.node &&
            c.target.kind === change.target.kind &&
            ('symbol' in c.target
              ? c.target.symbol === change.target.symbol
              : c.target.port === change.target.port),
        );
        if (item) {
          item.value = change.value;
          item.display = String(change.value);
          rig.control.modified = true;
          rig.control.revision++;
          return Response.json(rig);
        }
      }
    }
    // A preset's document takes a moment over Wi-Fi, as on a real device.
    if (path.startsWith(RIGS + '/') && !path.endsWith(FIRST))
      await new Promise((done) => setTimeout(done, 600));
    // Each reading has a new number; a repeated one counts as a lost device.
    if (path === '/api/v1/monitor') {
      const reading = replies[path] as { sequence: number };
      reading.sequence++;
    }
    if (method === 'GET' && Object.hasOwn(replies, path))
      return Response.json(replies[path]);
    return Response.json(
      { error: 'This action requires a device.' },
      { status: 404 },
    );
  };
  const url = location.href;
  history.replaceState(history.state, '', hash);
  return () => {
    window.fetch = fetch;
    window.EventSource = previous;
    history.replaceState(history.state, '', url);
  };
}
