// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useCallback, useEffect, useRef, useState } from 'react';

import { Loading } from '@oxidal/design-system/components/states';
import { likelyCountry } from '@oxidal/design-system/patterns/countries';
import {
  Setup,
  SetupAudio,
  type SetupAudioState,
  SetupController,
  SetupEnd,
  type SetupInterface,
  SetupLevel,
  SetupTone,
  SetupWelcome,
} from '@oxidal/design-system/patterns/setup';
import {
  levelVerdict,
  SETUP_STEPS,
  type SetupStepId,
} from '@oxidal/design-system/patterns/setup-steps';
import { WifiSetup } from '@oxidal/design-system/patterns/wifi-setup';

import { AddOns } from './AddOns';
import {
  audioDevices,
  graphAudioState,
  midiDevices,
  midiMap,
  type NetworkCommand,
  playbackState,
  playTestSound,
  rigAudioState,
  type SetupProgress,
  setupProgress,
  tuner,
  updateMidiMap,
} from './api';
import type { StreamConfig } from './generated/contract';
import { friendlyError } from './lib/friendlyError';
import { firstAfter, useLearnGate } from './midiLearn';
import { messageText } from './midiMessage';
import { useMonitorFeed } from './monitorFeed';
import { playStarter } from './recipes/playStarter';
import { starterCaptions, starterPresets } from './recipes/starterPresets';
import {
  joinedNetwork,
  leaveStep,
  setupInterfaces,
  setupStream,
  wifiStage,
} from './setupSteps';
import { useDeviceNetwork } from './useDeviceNetwork';
import { wifiNetworks } from './wifiNetworks';

type Place = SetupStepId | 'welcome' | 'end';

const sounds = starterPresets.map(({ id, name }) => ({
  id,
  name,
  caption: starterCaptions[id] ?? '',
}));
const EMPTY: SetupProgress = { done: [], skipped: [], finished: false };
/**
 * First setup on one screen: Wi-Fi, effects, audio interface, input level,
 * first tone and foot controller. The device remembers the step, because the
 * browser may come back at another address after a Wi-Fi change.
 * @see docs/device-service.md
 */
export function SetupScreen({
  connected,
  audioRunning,
  onLibrary,
  onRig,
}: {
  connected: boolean;
  audioRunning: boolean;
  /** Choose a sound. Setup keeps its step on the device. */
  onLibrary: () => void;
  onRig: () => void;
}) {
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  const [place, setPlace] = useState<Place>('welcome');
  const [stream, setStream] = useState<StreamConfig | null>(null);
  const [heard, setHeard] = useState(false);
  const [loadingTone, setLoadingTone] = useState<string>();
  const [toneError, setToneError] = useState('');
  async function startTone(id: string) {
    const recipe = starterPresets.find((item) => item.id === id);
    if (!recipe || loadingTone || !connected || audioRunning) return;
    setLoadingTone(id);
    setToneError('');
    try {
      await playStarter(recipe, stream);
    } catch (cause) {
      setToneError(friendlyError(cause, 'play ' + recipe.name));
    } finally {
      setLoadingTone(undefined);
    }
  }
  const [ready, setReady] = useState<Partial<Record<SetupStepId, boolean>>>({});
  const network = useDeviceNetwork(connected);
  const [asked, setAsked] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);

  const mark = useCallback(
    (id: SetupStepId, value: boolean) =>
      setReady((all) => (all[id] === value ? all : { ...all, [id]: value })),
    [],
  );
  const effectsInstalled = useCallback(() => mark('effects', true), [mark]);

  useEffect(() => {
    if (!connected || progress) return;
    let active = true;
    setupProgress()
      .catch(() => EMPTY)
      .then((saved) => {
        if (!active) return;
        // A finished setup that is opened again starts from the beginning.
        const start = saved.finished ? EMPTY : saved;
        setProgress(start);
        if (start.step) setPlace(start.step);
      });
    return () => {
      active = false;
    };
  }, [connected, progress]);

  if (!progress) return <Loading label="Opening setup…" />;

  const at = SETUP_STEPS.findIndex(({ id }) => id === place);
  const step = SETUP_STEPS[at]?.id;
  /** Losing the saved step only means setup would start again. */
  const go = (to: Place, next = progress) => {
    const saved: SetupProgress = {
      done: next.done,
      skipped: next.skipped,
      finished: to === 'end',
      ...(to !== 'welcome' && to !== 'end' ? { step: to } : {}),
    };
    setPlace(to);
    setProgress(saved);
    void setupProgress(saved).catch(() => undefined);
  };
  const finish = () => {
    void setupProgress({
      done: progress.done,
      skipped: progress.skipped,
      finished: true,
    }).catch(() => undefined);
    onRig();
  };
  const leave = (kind: 'done' | 'skipped') => {
    if (!step) return;
    setAsked(null);
    go(SETUP_STEPS[at + 1]?.id ?? 'end', leaveStep(progress, step, kind));
  };

  const stage = wifiStage(
    network.state,
    asked,
    network.error || network.readError,
    network.joinedSsid,
    answered
      ? undefined
      : {
          likely: likelyCountry(
            navigator.language,
            network.state?.radio?.country,
          ),
        },
  );
  const online = joinedNetwork(network.state);
  const first = online ? 1 : 0;
  const wireless = network.state?.interfaces.find((i) => i.kind === 'wifi');
  const join = (command: NetworkCommand, ssid: string) =>
    void network.run(command, ssid).then((ok) => {
      if (ok) setAsked(null);
    });

  return (
    <Setup
      wordmark={false}
      step={place}
      done={progress.done}
      skipped={progress.skipped}
      complete={
        step === 'wifi'
          ? stage.step === 'done' || stage.step === 'unavailable'
          : step === 'audio'
            ? heard || audioRunning
            : step === 'tone'
              ? audioRunning
              : Boolean(step && ready[step])
      }
      locked={
        Boolean(loadingTone) || (step === 'wifi' && stage.step === 'move')
      }
      onBack={() => {
        if (step === 'wifi' && asked !== null) return setAsked(null);
        if (step === 'wifi' && answered && stage.step === 'choose')
          return setAnswered(false);
        if (place === 'end') return go('controller');
        go(at <= first ? 'welcome' : SETUP_STEPS[at - 1]!.id);
      }}
      onSkip={() => leave('skipped')}
      onNext={() => leave('done')}
      onRig={finish}
    >
      {place === 'welcome' && (
        <SetupWelcome
          network={online}
          onStart={() =>
            go(
              SETUP_STEPS[first]!.id,
              online ? leaveStep(progress, 'wifi', 'done') : progress,
            )
          }
          onRig={finish}
        />
      )}
      {step === 'wifi' &&
        (!network.state && !network.readError ? (
          <Loading label="Reading Wi-Fi…" />
        ) : (
          <WifiSetup
            stage={stage}
            networks={wifiNetworks(network.state)}
            busy={network.busy || !connected}
            onCountry={(country) => {
              if (!country) return setAnswered(true);
              void network
                .run({ type: 'country', country })
                .then((ok) => ok && setAnswered(true));
            }}
            onChoose={({ ssid, secured, savedId }) => {
              const iface = wireless?.name;
              if (!iface) return;
              if (savedId)
                join(
                  { type: 'connect', interface: iface, uuid: savedId },
                  ssid,
                );
              else if (secured) setAsked(ssid);
              else join({ type: 'join_open', interface: iface, ssid }, ssid);
            }}
            onOther={() => setAsked('')}
            onJoin={(ssid, password) => {
              if (wireless)
                join(
                  { type: 'join', interface: wireless.name, ssid, password },
                  ssid,
                );
            }}
            onScan={() => void network.run({ type: 'scan' })}
            onKeep={() => {
              const transaction = network.state?.pending?.transaction;
              if (transaction)
                void network.run({ type: 'confirm', transaction });
            }}
          />
        ))}
      {step === 'effects' && (
        <AddOns
          setup
          connected={connected}
          audioRunning={audioRunning}
          onInstalled={effectsInstalled}
        />
      )}
      {step === 'audio' && (
        <AudioStep
          running={audioRunning}
          heard={heard}
          onHeard={setHeard}
          onStream={setStream}
        />
      )}
      {step === 'level' && (
        <LevelStep stream={stream} onGood={(good) => mark('level', good)} />
      )}
      {step === 'tone' && (
        <SetupTone
          playing={audioRunning}
          onLibrary={onLibrary}
          sounds={sounds}
          onPlay={(id) => void startTone(id)}
          loading={loadingTone}
          error={toneError}
          disabled={!connected}
        />
      )}
      {step === 'controller' && (
        <ControllerStep
          running={audioRunning}
          onHeard={() => mark('controller', true)}
          onNone={() => leave('skipped')}
          onTone={() => go('tone')}
        />
      )}
      {place === 'end' && (
        <SetupEnd
          sound={progress.done?.includes('audio') ?? false}
          skipped={progress.skipped ?? []}
          onStep={go}
          onRig={finish}
        />
      )}
    </Setup>
  );
}

/** Choose the interface and hear it. A rig that already plays is proof. */
function AudioStep({
  running,
  heard,
  onHeard,
  onStream,
}: {
  running: boolean;
  heard: boolean;
  onHeard: (heard: boolean) => void;
  onStream: (stream: StreamConfig) => void;
}) {
  const [interfaces, setInterfaces] = useState<SetupInterface[]>([]);
  const [selected, setSelected] = useState<string>();
  const [state, setState] = useState<SetupAudioState>('looking');
  const [message, setMessage] = useState<string>();
  const [looks, setLooks] = useState(0);
  useEffect(() => {
    let active = true;
    audioDevices()
      .then((devices) => {
        if (!active) return;
        const found = setupInterfaces(devices);
        setInterfaces(found);
        setSelected((now) =>
          found.some(({ id }) => id === now) ? now : found[0]?.id,
        );
        setState(found.length ? 'choose' : 'none');
      })
      .catch(() => {
        if (active) setState('none');
      });
    return () => {
      active = false;
    };
  }, [looks]);

  async function test() {
    if (!selected) return;
    setState('starting');
    try {
      const found = await playTestSound(selected);
      const stream = setupStream(found);
      if (!stream) {
        setMessage(
          'This interface has no guitar input. Choose or connect one that has.',
        );
        setState('failed');
        return;
      }
      onStream(stream);
      setState('playing');
    } catch (cause) {
      setMessage(friendlyError(cause, 'play the test sound'));
      setState('failed');
    }
  }
  return (
    <SetupAudio
      interfaces={interfaces}
      selected={selected}
      state={interfaces.length && (running || heard) ? 'heard' : state}
      message={message}
      onSelect={(id) => {
        if (running) return;
        setSelected(id);
        onHeard(false);
        setState('choose');
      }}
      onLook={() => {
        setState('looking');
        setLooks((n) => n + 1);
      }}
      onTest={() => void test()}
      onHeard={(yes) => {
        onHeard(yes);
        if (!yes) setState('silent');
      }}
    />
  );
}

/** Listens to the guitar. With nothing playing, the device's tuner session
 * opens the interface with its output muted. */
function LevelStep({
  stream,
  onGood,
}: {
  stream: StreamConfig | null;
  onGood: (good: boolean) => void;
}) {
  const feed = useMonitorFeed(100);
  const [error, setError] = useState('');
  const [peak, setPeak] = useState<number | null>(null);
  const good = useRef(onGood);
  useEffect(() => {
    good.current = onGood;
  });
  useEffect(() => {
    let opened = false;
    let closed = false;
    const close = () => void tuner({ enabled: false }).catch(() => undefined);
    void (async () => {
      const states = await Promise.all([
        playbackState(),
        rigAudioState(),
        graphAudioState(),
      ]);
      if (closed || states.some((state) => state.phase === 'running')) return;
      await tuner({
        enabled: true,
        output_muted: true,
        ...(stream ? { stream } : {}),
      });
      opened = true;
      if (closed) close();
    })().catch((cause: unknown) => {
      if (!closed) setError(friendlyError(cause, 'listen to your guitar'));
    });
    // The device closes the session by itself when nobody asks for it.
    const keep = window.setInterval(() => {
      if (opened) void tuner().catch(() => undefined);
    }, 5000);
    return () => {
      closed = true;
      window.clearInterval(keep);
      if (opened) close();
    };
  }, [stream]);

  const channels = feed.snapshot?.audio?.input;
  const now = channels ? Math.max(...channels.map((c) => c.peak_dbfs)) : null;
  // Cable noise is not playing: wait for something louder than -50 dBFS.
  const loudest = now !== null && now > -50 ? Math.max(peak ?? now, now) : peak;
  if (loudest !== peak) setPeak(loudest);
  const verdict = levelVerdict(loudest);
  useEffect(() => good.current(verdict === 'good'), [verdict]);
  return (
    <SetupLevel
      value={now}
      peak={loudest}
      error={error || undefined}
      onAgain={() => setPeak(null)}
    />
  );
}

const QUIET_MS = 15_000;

/** Listens for one switch. It only chooses an input when none is saved. */
function ControllerStep({
  running,
  onHeard,
  onNone,
  onTone,
}: {
  running: boolean;
  onHeard: () => void;
  onNone: () => void;
  onTone: () => void;
}) {
  const [listening, setListening] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [found, setFound] = useState<{ name: string; message: string }>();
  const [error, setError] = useState('');
  const heard = useRef(onHeard);
  useEffect(() => {
    heard.current = onHeard;
  });
  const active = listening && running && !found;
  useLearnGate(active, (cause) =>
    setError(friendlyError(cause, 'listen to the controller')),
  );
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let start: number | undefined;
    let name = 'Your controller';
    const read = async () => {
      const [native, rig, graph] = await Promise.all([
        playbackState(),
        rigAudioState(),
        graphAudioState(),
      ]);
      return native.phase === 'running'
        ? native.midi
        : rig.phase === 'running'
          ? rig.control?.midi
          : graph.midi;
    };
    const choose = async () => {
      const [map, devices] = await Promise.all([midiMap(), midiDevices()]);
      const input = map.input ?? devices.inputs[0]?.id;
      name = devices.inputs.find(({ id }) => id === input)?.name ?? name;
      if (map.input || !input) return Boolean(map.input);
      await updateMidiMap({
        expected_revision: map.revision,
        input,
        extra_inputs: map.extra_inputs ?? [],
        channel: map.channel,
        entries: map.entries,
        navigation: map.navigation,
      });
      return true;
    };
    void (async () => {
      let chosen = false;
      while (!stopped) {
        try {
          chosen ||= await choose();
          const status = chosen ? await read() : null;
          if (status && !stopped) {
            // A restarted worker counts from zero again.
            if (start === undefined || status.events < start)
              start = status.events;
            const message = firstAfter(status, start);
            if (message) {
              setFound({ name, message: messageText(message) });
              heard.current();
              return;
            }
          }
          if (!stopped) setError('');
        } catch (cause) {
          if (!stopped)
            setError(friendlyError(cause, 'listen to the controller'));
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    })();
    const timer = window.setTimeout(() => setQuiet(true), QUIET_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [active]);
  return (
    <SetupController
      state={
        !listening
          ? { step: 'ask' }
          : found
            ? { step: 'heard', ...found }
            : running
              ? { step: 'listen', quiet }
              : { step: 'silent' }
      }
      error={error || undefined}
      onAnswer={(yes) => (yes ? setListening(true) : onNone())}
      onTone={onTone}
    />
  );
}
