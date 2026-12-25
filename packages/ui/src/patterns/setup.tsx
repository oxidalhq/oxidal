// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle,
  Footprints,
  Guitar,
  MusicNotes,
  Play,
  SlidersHorizontal,
  WarningCircle,
  Waveform,
  WifiHigh,
} from '@phosphor-icons/react';
import { type ReactNode, useEffect, useRef } from 'react';

import { Button } from '../components/ui/button';
import { List, ListRow } from '../components/ui/list-row';
import { Loading, Progress } from '../components/ui/states';
import { Caption, Eyebrow } from '../components/ui/text';
import { cn } from '../lib/cn';
import { Meter } from '../widgets/meter';
import { SettingNotice } from './settings-page';
import { SetupArt } from './setup-art';
import { levelVerdict, SETUP_STEPS, type SetupStepId } from './setup-steps';

const ICONS = {
  wifi: WifiHigh,
  effects: SlidersHorizontal,
  audio: Waveform,
  level: Guitar,
  tone: MusicNotes,
  controller: Footprints,
} satisfies Record<SetupStepId, typeof WifiHigh>;

/** The question a step asks. Takes focus so a screen reader hears each step. */
export function SetupHeading({
  title,
  text,
  large = false,
}: {
  title: string;
  text: string;
  /** The welcome and end screens. */
  large?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <div className="grid gap-2">
      <h1
        ref={heading}
        tabIndex={-1}
        className={cn(
          'm-0 font-serif font-semibold text-balance outline-none!',
          large
            ? 'text-[clamp(2.4rem,4vw,3.75rem)] leading-[1.05] tracking-tight'
            : 'text-3xl leading-tight',
        )}
      >
        {title}
      </h1>
      <p className="m-0 max-w-prose text-base leading-relaxed text-muted-foreground">
        {text}
      </p>
    </div>
  );
}

/**
 * First setup on one screen. The top and bottom bars stay put and only the
 * middle changes. Skip becomes Next once the step has what it needs.
 */
export function Setup({
  step,
  done = [],
  skipped = [],
  complete = false,
  locked = false,
  wordmark = true,
  onBack,
  onSkip,
  onNext,
  onRig,
  children,
}: {
  step: SetupStepId | 'welcome' | 'end';
  done?: readonly SetupStepId[];
  skipped?: readonly SetupStepId[];
  /** This step has what it needs. */
  complete?: boolean;
  /** Work is running that this step must finish first. */
  locked?: boolean;
  /** Off inside the app, whose own bar already shows it. */
  wordmark?: boolean;
  onBack: () => void;
  onSkip: () => void;
  onNext: () => void;
  onRig: () => void;
  children: ReactNode;
}) {
  const index = SETUP_STEPS.findIndex(({ id }) => id === step);
  const current = SETUP_STEPS[index];
  return (
    <div
      className={cn(
        'mx-auto grid w-full max-w-6xl grid-rows-[auto_minmax(0,1fr)_auto]',
        wordmark ? 'min-h-svh' : 'min-h-[calc(100svh-4rem)]',
      )}
    >
      <header className="sticky top-0 z-10 grid bg-background px-5 pb-3 sm:px-8">
        {wordmark && (
          <div className="flex min-h-touch items-center pt-4">
            <img
              src="/brand/wordmark.svg"
              alt="Oxidal"
              className="h-5 w-auto [[data-display=stage]_&]:invert"
            />
          </div>
        )}
        <div
          className={cn(
            'flex min-h-touch items-center gap-3',
            wordmark && 'md:-mt-touch',
          )}
        >
          {current && (
            <Caption as="span" className="md:hidden">
              Step {index + 1} of {SETUP_STEPS.length} · {current.title}
            </Caption>
          )}
          {/* Welcome and the end screen offer it as their main button. */}
          {current && (
            <Button
              size="sm"
              variant="ghost"
              className="-mr-3 ml-auto"
              onClick={onRig}
            >
              Go to Rig <ArrowRight aria-hidden="true" />
            </Button>
          )}
        </div>
        {current && (
          <div className="md:hidden">
            <Progress
              label="Setup progress"
              value={((index + 1) / SETUP_STEPS.length) * 100}
            />
          </div>
        )}
      </header>
      <div
        className={cn(
          'grid px-5 py-4 sm:px-8 md:py-10',
          current
            ? 'content-start md:grid-cols-[13rem_minmax(0,1fr)] md:gap-12'
            : 'content-start lg:content-center',
        )}
      >
        {current && (
          <ol
            aria-label="Setup steps"
            className="m-0 hidden list-none content-start gap-5 p-0 md:grid"
          >
            {SETUP_STEPS.map((item, at) => {
              const Icon = ICONS[item.id];
              const state = done.includes(item.id)
                ? 'Done'
                : skipped.includes(item.id)
                  ? 'Skipped'
                  : 'note' in item
                    ? item.note
                    : undefined;
              return (
                <li
                  key={item.id}
                  aria-current={at === index ? 'step' : undefined}
                  className="grid min-h-10 grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-3"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'grid size-10 place-items-center rounded-lg',
                      at === index
                        ? 'bg-brand text-brand-foreground'
                        : done.includes(item.id)
                          ? 'bg-brand/12 text-brand'
                          : 'bg-raised text-muted-foreground',
                    )}
                  >
                    {done.includes(item.id) && at !== index ? (
                      <Check className="size-5" />
                    ) : (
                      <Icon className="size-5" />
                    )}
                  </span>
                  <span className="grid gap-0.5">
                    <span
                      className={cn(
                        'text-sm',
                        at === index
                          ? 'font-semibold'
                          : 'text-muted-foreground',
                      )}
                    >
                      {item.title}
                    </span>
                    {state && (
                      <Caption as="span" className="text-xs">
                        {state}
                      </Caption>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        <div
          className={cn(
            'grid content-start gap-6',
            current
              ? 'lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-12'
              : 'lg:grid-cols-[4fr_5fr] lg:items-center lg:gap-16',
          )}
        >
          <SetupArt
            scene={step}
            done={step === 'end' ? true : complete}
            className={cn(
              'lg:order-last',
              current
                ? 'h-40 p-1 sm:h-44 lg:h-80 lg:p-5 max-lg:[@media(max-height:46rem)]:h-28'
                : 'h-56 p-4 sm:h-72 lg:h-[26rem] lg:p-8',
            )}
          />
          <main className="grid w-full max-w-xl content-start gap-6">
            {children}
          </main>
        </div>
      </div>
      {step !== 'welcome' && (
        <footer className="sticky bottom-0 z-10 flex items-center justify-between gap-3 bg-background px-5 py-4 sm:px-8">
          <Button variant="ghost" className="-ml-3" onClick={onBack}>
            <ArrowLeft aria-hidden="true" /> Back
          </Button>
          {current &&
            (complete ? (
              <Button disabled={locked} onClick={onNext}>
                {index === SETUP_STEPS.length - 1 ? 'Finish' : 'Next'}{' '}
                <ArrowRight aria-hidden="true" />
              </Button>
            ) : (
              <Button variant="outline" disabled={locked} onClick={onSkip}>
                Skip
              </Button>
            ))}
        </footer>
      )}
    </div>
  );
}

/** The first thing a new player sees. */
export function SetupWelcome({
  network,
  onStart,
  onRig,
}: {
  /** Already online, so the Wi-Fi step is not needed. */
  network?: string;
  onStart: () => void;
  onRig: () => void;
}) {
  return (
    <>
      <Eyebrow className="-mb-3 text-brand">Welcome to Oxidal</Eyebrow>
      <SetupHeading
        large
        title="Set up your rig."
        text="Connect your guitar and hear a first sound. You can skip any step and return to setup from Settings."
      />
      {network && (
        <Caption>Oxidal is already on {network}, so Wi-Fi is done.</Caption>
      )}
      <span className="flex flex-wrap gap-2">
        <Button onClick={onStart}>
          Start setup <ArrowRight aria-hidden="true" />
        </Button>
        <Button variant="outline" onClick={onRig}>
          Go to Rig
        </Button>
      </span>
      <ul
        aria-label="What setup covers"
        className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-3 p-0 pt-2"
      >
        {SETUP_STEPS.map(({ id, title }) => {
          const Icon = ICONS[id];
          return (
            <li key={id} className="flex items-center gap-2.5 text-sm">
              <Icon aria-hidden="true" className="size-5 shrink-0 text-brand" />
              {title}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export type SetupInterface = { id: string; name: string; caption: string };
export type SetupAudioState =
  | 'looking'
  | 'none'
  | 'choose'
  | 'starting'
  | 'playing'
  | 'silent'
  | 'heard'
  | 'failed';

/** Choose the interface, then prove it with a test sound. */
export function SetupAudio({
  interfaces,
  selected,
  state,
  message,
  onSelect,
  onLook,
  onTest,
  onHeard,
}: {
  interfaces: SetupInterface[];
  selected?: string;
  state: SetupAudioState;
  /** What went wrong, when the device could say. */
  message?: string;
  onSelect: (id: string) => void;
  onLook: () => void;
  onTest: () => void;
  onHeard: (heard: boolean) => void;
}) {
  const busy = state === 'starting';
  return (
    <>
      <SetupHeading
        title="Connect your audio interface"
        text="Plug it into a USB port on the Oxidal device, then connect your headphones or speakers to it."
      />
      {state === 'looking' && <Loading label="Looking for an interface…" />}
      {state === 'none' && (
        <>
          <SettingNotice tone="warning" className="border-b-0">
            No audio interface found. Check its cable and power, then look
            again.
          </SettingNotice>
          <Button className="justify-self-start" onClick={onLook}>
            Look again
          </Button>
        </>
      )}
      {state !== 'looking' && state !== 'none' && (
        <>
          <List aria-label="Audio interfaces">
            {interfaces.map((item) => (
              <ListRow
                key={item.id}
                title={item.name}
                caption={item.caption}
                selected={item.id === selected}
                trailing={
                  item.id === selected && (
                    <Check aria-label="Chosen" className="size-5" />
                  )
                }
                onClick={() => onSelect(item.id)}
              />
            ))}
          </List>
          {state === 'failed' && (
            <SettingNotice tone="error" className="border-b-0">
              {message ??
                'This interface did not start. Unplug it, plug it in again and retry.'}
            </SettingNotice>
          )}
          {state === 'playing' ? (
            <div className="grid gap-3">
              <p role="status" className="m-0 text-base font-medium">
                Did you hear the test sound?
              </p>
              <span className="flex flex-wrap gap-2">
                <Button onClick={() => onHeard(true)}>Yes</Button>
                <Button variant="outline" onClick={() => onHeard(false)}>
                  No
                </Button>
              </span>
            </div>
          ) : state === 'heard' ? (
            <Verdict good>Sound works.</Verdict>
          ) : (
            <div className="grid justify-items-start gap-3">
              {state === 'silent' && (
                <Verdict>
                  Turn up the headphone or speaker volume on the interface and
                  check which socket you are using.
                </Verdict>
              )}
              <Caption>
                The test sound is short. Start with the volume low.
              </Caption>
              <Button disabled={!selected || busy} onClick={onTest}>
                <Play aria-hidden="true" />{' '}
                {busy
                  ? 'Starting…'
                  : state === 'choose'
                    ? 'Play test sound'
                    : 'Try again'}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function Verdict({
  good = false,
  children,
}: {
  good?: boolean;
  children: ReactNode;
}) {
  const Icon = good ? CheckCircle : WarningCircle;
  return (
    <p role="status" className="m-0 flex items-start gap-2 text-base">
      <Icon
        aria-hidden="true"
        className={cn('mt-0.5 size-5 shrink-0', !good && 'text-brand')}
      />
      <span>{children}</span>
    </p>
  );
}

const ADVICE = {
  waiting: 'Waiting for your guitar. Play now.',
  low: 'Too low. Turn the input gain on your interface up a little.',
  good: 'Good level. Leave the gain where it is.',
  hot: 'Too hot. Turn the input gain on your interface down a little.',
} as const;

/** Play the loudest chord and set the gain knob on the interface. */
export function SetupLevel({
  value,
  peak,
  error,
  onAgain,
}: {
  /** Level now, in dBFS. */
  value: number | null;
  /** Loudest peak since listening began. */
  peak: number | null;
  error?: string;
  onAgain: () => void;
}) {
  const verdict = levelVerdict(peak);
  return (
    <>
      <SetupHeading
        title="Play your loudest chord"
        text="Pick hard, as you would on stage. Adjust the gain knob on your interface, not in Oxidal."
      />
      {error && (
        <SettingNotice tone="error" className="border-b-0">
          {error}
        </SettingNotice>
      )}
      <Meter
        label="Guitar input"
        value={value}
        peak={peak}
        clipped={peak !== null && peak >= 0}
        size="lg"
      />
      {verdict === 'waiting' ? (
        <Caption role="status">{ADVICE.waiting}</Caption>
      ) : (
        <Verdict good={verdict === 'good'}>{ADVICE[verdict]}</Verdict>
      )}
      {verdict !== 'waiting' && (
        <Button
          variant="outline"
          className="justify-self-start"
          onClick={onAgain}
        >
          Check again
        </Button>
      )}
    </>
  );
}

/** Allow a first sound with only the built-in effects. */
export function SetupTone({
  playing,
  sounds,
  onPlay,
  disabled,
  loading,
  error,
  onLibrary,
}: {
  playing: boolean;
  sounds: { id: string; name: string; caption: string }[];
  onPlay: (id: string) => void;
  disabled?: boolean;
  loading?: string;
  error?: string;
  onLibrary: () => void;
}) {
  return (
    <>
      <SetupHeading
        title="Choose a first tone"
        text={
          playing
            ? 'Keep playing or open the Library to choose another sound.'
            : 'Choose a starter to save and play it. No downloads needed.'
        }
      />
      {error && (
        <SettingNotice tone="error" className="border-b-0">
          {error}
        </SettingNotice>
      )}
      {playing ? (
        <Verdict good>A sound is playing.</Verdict>
      ) : (
        <List aria-label="Starter presets">
          {sounds.map((sound) => (
            <ListRow
              key={sound.id}
              title={sound.name}
              caption={sound.caption}
              trailing={
                loading === sound.id ? (
                  <Caption role="status">Loading…</Caption>
                ) : null
              }
              onClick={disabled || loading ? undefined : () => onPlay(sound.id)}
            />
          ))}
        </List>
      )}
      <Button
        className="justify-self-start"
        variant="outline"
        disabled={Boolean(loading)}
        onClick={onLibrary}
      >
        Open the Library
      </Button>
    </>
  );
}

export type SetupControllerState =
  | { step: 'ask' }
  /** Switches are only heard while a sound plays. */
  | { step: 'silent' }
  | { step: 'listen'; quiet?: boolean }
  | { step: 'heard'; name: string; message: string };

/** Ask first: most of the step disappears for players without one. */
export function SetupController({
  state,
  error,
  onAnswer,
  onTone,
}: {
  state: SetupControllerState;
  error?: string;
  onAnswer: (yes: boolean) => void;
  /** Go back and choose a first tone. */
  onTone: () => void;
}) {
  if (state.step === 'silent')
    return (
      <>
        <SetupHeading
          key="silent"
          title="Choose a tone first"
          text="Oxidal listens to your foot controller while a sound is playing."
        />
        <Button className="justify-self-start" onClick={onTone}>
          Choose a first tone
        </Button>
      </>
    );
  if (state.step === 'ask')
    return (
      <>
        <SetupHeading
          title="Do you have a foot controller?"
          text="A MIDI pedal can change scenes while you play. You do not need one."
        />
        <span className="flex flex-wrap gap-2">
          <Button onClick={() => onAnswer(true)}>Yes, connect it</Button>
          <Button variant="outline" onClick={() => onAnswer(false)}>
            No
          </Button>
        </span>
      </>
    );
  return (
    <>
      <SetupHeading
        title="Press any switch"
        text="Connect the controller to the Oxidal device and turn it on, then press one of its switches."
      />
      {error && (
        <SettingNotice tone="error" className="border-b-0">
          {error}
        </SettingNotice>
      )}
      {state.step === 'heard' ? (
        <div className="grid gap-2">
          <Verdict good>{state.name} works.</Verdict>
          <Caption>
            It sent {state.message}. Choose what each switch does later, in
            Settings under MIDI.
          </Caption>
        </div>
      ) : state.quiet ? (
        <Verdict>
          Nothing heard yet. Check the cable or battery, and that the controller
          is in a MIDI mode. Oxidal is still listening.
        </Verdict>
      ) : (
        <Loading label="Listening for a switch…" />
      )}
    </>
  );
}

/** What is ready, and what was left for later. */
export function SetupEnd({
  sound,
  skipped,
  onStep,
  onRig,
}: {
  /** The test sound was heard. */
  sound: boolean;
  skipped: readonly SetupStepId[];
  onStep: (step: SetupStepId) => void;
  onRig: () => void;
}) {
  return (
    <>
      <SetupHeading
        large
        title={sound ? 'Your rig is ready' : 'Almost ready'}
        text={
          sound
            ? 'You can return to setup from Settings under Before you play.'
            : 'Oxidal needs an audio interface before it can make sound.'
        }
      />
      <Button className="justify-self-start" onClick={onRig}>
        Go to Rig <ArrowRight aria-hidden="true" />
      </Button>
      {skipped.length > 0 && (
        <section aria-labelledby="setup-skipped" className="grid gap-1 pt-4">
          <h2 id="setup-skipped" className="m-0 text-base font-semibold">
            Skipped for now
          </h2>
          <ul className="m-0 grid list-none divide-y divide-border p-0">
            {SETUP_STEPS.filter(({ id }) => skipped.includes(id)).map(
              ({ id, title }) => (
                <li
                  key={id}
                  className="flex min-h-touch items-center justify-between gap-3 py-2 text-sm font-medium"
                >
                  {title}
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Do it now: ${title}`}
                    onClick={() => onStep(id)}
                  >
                    Do it now
                  </Button>
                </li>
              ),
            )}
          </ul>
        </section>
      )}
    </>
  );
}
