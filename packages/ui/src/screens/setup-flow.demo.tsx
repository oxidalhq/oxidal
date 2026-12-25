// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
import { useEffect, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  RecommendedPacks,
  SetupEffects,
  type StemModel,
  StemSplittingSetup,
} from '../patterns/add-ons';
import {
  Setup,
  SetupAudio,
  type SetupAudioState,
  SetupController,
  type SetupControllerState,
  SetupEnd,
  SetupLevel,
  SetupTone,
  SetupWelcome,
} from '../patterns/setup';
import {
  levelVerdict,
  SETUP_STEPS,
  type SetupStepId,
} from '../patterns/setup-steps';
import { WifiSetup, type WifiSetupStage } from '../patterns/wifi-setup';
import {
  INTERFACES,
  MODELS,
  NETWORKS,
  PACKS,
  STARTERS,
} from './setup-flow.fixtures';

const without = (all: SetupStepId[], step: SetupStepId) =>
  all.filter((item) => item !== step);

/** The whole setup with a stand-in device, clickable from start to finish. */
export function SetupFlowDemo({ network }: { network?: string }) {
  const [step, setStep] = useState<SetupStepId | 'welcome' | 'end' | 'rig'>(
    'welcome',
  );
  const [done, setDone] = useState<SetupStepId[]>(network ? ['wifi'] : []);
  const [skipped, setSkipped] = useState<SetupStepId[]>([]);
  const [wifi, setWifi] = useState<WifiSetupStage>(
    network
      ? { step: 'done', ssid: network }
      : { step: 'country', country: 'NZ' },
  );
  const [packs, setPacks] = useState(PACKS);
  const [installing, setInstalling] = useState(false);
  const [models, setModels] = useState(MODELS);
  const [download, setDownload] = useState<{
    mode: StemModel['mode'];
    done: number;
    total: number;
  }>();
  const [device, setDevice] = useState<string>();
  const [audio, setAudio] = useState<SetupAudioState>('choose');
  const [peak, setPeak] = useState<number | null>(null);
  const [tone, setTone] = useState(false);
  const [pedal, setPedal] = useState<SetupControllerState>({ step: 'ask' });

  const moving = wifi.step === 'move';
  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(
      () =>
        setWifi((now) =>
          now.step !== 'move'
            ? now
            : now.secondsLeft > 1
              ? { ...now, secondsLeft: now.secondsLeft - 1 }
              : {
                  step: 'choose',
                  error: `${now.ssid} was not confirmed in time, so Oxidal went back to its hotspot. Try again.`,
                },
        ),
      1000,
    );
    return () => clearInterval(timer);
  }, [moving]);
  useEffect(() => {
    if (!installing) return;
    const timer = setTimeout(() => {
      setInstalling(false);
      setPacks([]);
    }, 1500);
    return () => clearTimeout(timer);
  }, [installing]);
  const mode = download?.mode;
  useEffect(() => {
    if (!mode) return;
    const tick = setInterval(
      () =>
        setDownload(
          (now) =>
            now && {
              ...now,
              done: Math.min(now.total, now.done + now.total / 10),
            },
        ),
      200,
    );
    const finish = setTimeout(() => {
      setDownload(undefined);
      setModels((all) =>
        all.map((model) =>
          model.mode === mode
            ? { ...model, installed: true, removable: true }
            : model,
        ),
      );
    }, 2200);
    return () => {
      clearInterval(tick);
      clearTimeout(finish);
    };
  }, [mode]);
  useEffect(() => {
    if (audio !== 'starting') return;
    const timer = setTimeout(() => setAudio('playing'), 600);
    return () => clearTimeout(timer);
  }, [audio]);
  useEffect(() => {
    if (step !== 'level' || peak !== null) return;
    const timer = setTimeout(() => setPeak(-9.4), 1200);
    return () => clearTimeout(timer);
  }, [step, peak]);
  useEffect(() => {
    if (pedal.step !== 'listen') return;
    const timer = setTimeout(
      () =>
        setPedal({
          step: 'heard',
          name: 'Switch A',
          message: 'CC 16 on channel 1',
        }),
      1500,
    );
    return () => clearTimeout(timer);
  }, [pedal]);

  if (step === 'rig')
    return (
      <div className="grid justify-items-start gap-3 p-8">
        <p className="m-0">The Rig opens here.</p>
        <Button variant="outline" onClick={() => setStep('welcome')}>
          Start this example again
        </Button>
      </div>
    );

  const at = SETUP_STEPS.findIndex(({ id }) => id === step);
  const after = SETUP_STEPS[at + 1]?.id ?? 'end';
  const complete: Record<SetupStepId, boolean> = {
    wifi: wifi.step === 'done',
    effects:
      !packs.length ||
      Boolean(download) ||
      models.some((model) => model.installed),
    audio: audio === 'heard',
    level: levelVerdict(peak) === 'good',
    tone,
    controller: pedal.step === 'heard',
  };
  const leave = (kind: 'done' | 'skipped') => {
    if (at < 0) return;
    const id = SETUP_STEPS[at]!.id;
    setDone((all) => [...without(all, id), ...(kind === 'done' ? [id] : [])]);
    setSkipped((all) => [
      ...without(all, id),
      ...(kind === 'skipped' ? [id] : []),
    ]);
    setStep(after);
  };
  const first = network ? 1 : 0;
  const back = () => {
    if (step === 'wifi' && (wifi.step === 'password' || moving))
      return setWifi({ step: 'choose' });
    if (step === 'wifi' && wifi.step === 'choose')
      return setWifi({ step: 'country', country: 'NZ' });
    if (step === 'controller' && pedal.step !== 'ask')
      return setPedal({ step: 'ask' });
    if (step === 'end') return setStep('controller');
    setStep(at <= first ? 'welcome' : SETUP_STEPS[at - 1]!.id);
  };
  const move = (ssid: string) =>
    setWifi({ step: 'move', ssid, secondsLeft: 90 });

  return (
    <Setup
      step={step}
      done={done}
      skipped={skipped}
      complete={at >= 0 && complete[SETUP_STEPS[at]!.id]}
      locked={(step === 'wifi' && moving) || (step === 'effects' && installing)}
      onBack={back}
      onSkip={() => leave('skipped')}
      onNext={() => leave('done')}
      onRig={() => setStep('rig')}
    >
      {step === 'welcome' && (
        <SetupWelcome
          network={network}
          onStart={() => setStep(SETUP_STEPS[first]!.id)}
          onRig={() => setStep('rig')}
        />
      )}
      {step === 'wifi' && (
        <WifiSetup
          stage={wifi}
          networks={NETWORKS}
          onCountry={() => setWifi({ step: 'choose' })}
          onChoose={({ ssid, secured }) =>
            secured ? setWifi({ step: 'password', ssid }) : move(ssid)
          }
          onOther={() => setWifi({ step: 'password', ssid: '' })}
          onJoin={move}
          onScan={() => undefined}
          onKeep={() => {
            if (wifi.step === 'move')
              setWifi({ step: 'done', ssid: wifi.ssid });
          }}
        />
      )}
      {step === 'effects' && (
        <SetupEffects>
          <RecommendedPacks
            names={packs}
            ready={packs.length ? 95 : 264}
            readyAfter={264}
            total={331}
            installing={installing}
            onInstall={() => setInstalling(true)}
          />
          <StemSplittingSetup
            programInstalled
            models={models}
            download={download}
            onInstall={(next) =>
              setDownload({
                mode: next,
                done: 0,
                total: models.find((model) => model.mode === next)!.bytes,
              })
            }
            onRemove={(next) => {
              setDownload(undefined);
              setModels((all) =>
                all.map((model) =>
                  model.mode === next
                    ? { ...model, installed: false, removable: false }
                    : model,
                ),
              );
            }}
          />
        </SetupEffects>
      )}
      {step === 'audio' && (
        <SetupAudio
          interfaces={INTERFACES}
          selected={device}
          state={audio}
          onSelect={(id) => {
            setDevice(id);
            setAudio('choose');
          }}
          onLook={() => setAudio('choose')}
          onTest={() => setAudio('starting')}
          onHeard={(heard) => setAudio(heard ? 'heard' : 'silent')}
        />
      )}
      {step === 'level' && (
        <SetupLevel
          value={peak === null ? null : peak - 6}
          peak={peak}
          onAgain={() => setPeak(null)}
        />
      )}
      {step === 'tone' && (
        <SetupTone
          sounds={STARTERS}
          onPlay={() => setTone(true)}
          playing={tone}
          onLibrary={() => setTone(true)}
        />
      )}
      {step === 'controller' && (
        <SetupController
          key={pedal.step === 'ask' ? 'ask' : 'listen'}
          state={pedal}
          onTone={() => setStep('tone')}
          onAnswer={(yes) =>
            yes ? setPedal({ step: 'listen' }) : leave('skipped')
          }
        />
      )}
      {step === 'end' && (
        <SetupEnd
          sound={done.includes('audio')}
          skipped={skipped}
          onStep={setStep}
          onRig={() => setStep('rig')}
        />
      )}
    </Setup>
  );
}
