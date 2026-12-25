// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';

import {
  RecommendedPacks,
  SetupEffects,
  StemSplittingSetup,
} from '../patterns/add-ons';
import {
  Setup,
  SetupAudio,
  type SetupAudioState,
  SetupController,
  SetupEnd,
  SetupLevel,
  SetupTone,
} from '../patterns/setup';
import { SETUP_STEPS, type SetupStepId } from '../patterns/setup-steps';
import { WifiSetup, type WifiSetupStage } from '../patterns/wifi-setup';
import { SetupFlowDemo } from './setup-flow.demo';
import {
  INTERFACES,
  MODELS,
  NETWORKS,
  PACKS,
  STARTERS,
} from './setup-flow.fixtures';

/** First setup on one screen: six steps, each with Back, Skip and Go to Rig. */
const meta: Meta = {
  id: 'screens-setup-flow',
  title: 'Focus/Screens/Setup flow',
  parameters: { layout: 'fullscreen' },
};
export default meta;

export const WholeFlow: StoryObj = {
  name: 'Whole flow (click through)',
  render: () => <SetupFlowDemo />,
};

export const AlreadyOnline: StoryObj = {
  name: 'Whole flow, already online',
  render: () => <SetupFlowDemo network="Home 5G" />,
};

export const WalkThrough: StoryObj = {
  name: 'Test: finish setup, skipping two steps',
  render: WholeFlow.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const press = async (name: string) =>
      userEvent.click(
        await canvas.findByRole('button', { name }, { timeout: 4000 }),
      );
    const heading = async (name: string) =>
      expect(await canvas.findByRole('heading', { name })).toBeVisible();
    await press('Start setup');
    await heading('Which country are you in?');
    await press('Use this country');
    await press('Join Home 5G');
    await userEvent.type(canvas.getByLabelText('Wi-Fi password'), 'loud amp 1');
    await press('Join');
    await heading('Now join Home 5G here');
    await expect(canvas.getByRole('button', { name: 'Skip' })).toBeDisabled();
    await press('It works');
    await press('Next');
    await heading('Add effects and stem splitting');
    await press('Skip');
    await userEvent.click(canvas.getByRole('button', { name: /Hotone Jogg/ }));
    await press('Play test sound');
    await press('Yes');
    await press('Next');
    await press('Next');
    await heading('Choose a first tone');
    await userEvent.click(canvas.getByRole('button', { name: /Clean Start/ }));
    await expect(canvas.getByText('A sound is playing.')).toBeVisible();
    await press('Next');
    await press('No');
    await heading('Your rig is ready');
    await press('Do it now: Effects and stem splitting');
    await heading('Add effects and stem splitting');
    await expect(
      canvas.getByRole('button', { name: 'Go to Rig' }),
    ).toBeVisible();
  },
};

/** One step as it looks after the steps before it were finished. */
function Still({
  step,
  skipped = [],
  complete,
  locked,
  children,
}: {
  step: SetupStepId | 'end';
  skipped?: SetupStepId[];
  complete?: boolean;
  locked?: boolean;
  children: ReactNode;
}) {
  const at = SETUP_STEPS.findIndex(({ id }) => id === step);
  return (
    <Setup
      step={step}
      done={SETUP_STEPS.slice(0, at < 0 ? undefined : at)
        .map(({ id }) => id)
        .filter((id) => !skipped.includes(id))}
      skipped={skipped}
      complete={complete}
      locked={locked}
      onBack={fn()}
      onSkip={fn()}
      onNext={fn()}
      onRig={fn()}
    >
      {children}
    </Setup>
  );
}

const wifi = (
  name: string,
  stage: WifiSetupStage,
  networks = NETWORKS,
): StoryObj => ({
  name,
  render: () => (
    <Still
      step="wifi"
      complete={stage.step === 'done' || stage.step === 'unavailable'}
      locked={stage.step === 'move'}
    >
      <WifiSetup
        stage={stage}
        networks={networks}
        onCountry={fn()}
        onChoose={fn()}
        onJoin={fn()}
        onScan={fn()}
        onKeep={fn()}
        onOther={fn()}
      />
    </Still>
  ),
});
export const WifiCountry = wifi('1 Wi-Fi: country', {
  step: 'country',
  country: 'NZ',
});
export const WifiCountryNone = wifi('1 Wi-Fi: country, no guess', {
  step: 'country',
  country: null,
});
export const WifiCountryFailed = wifi('1 Wi-Fi: country not saved', {
  step: 'country',
  country: 'AU',
  error:
    'The hotspot uses a channel that this country does not allow. Set it to Automatic in Settings → Network first',
});
export const WifiChoose = wifi('1 Wi-Fi: choose', { step: 'choose' });
export const WifiNone = wifi('1 Wi-Fi: none found', { step: 'choose' }, []);
export const WifiPassword = wifi('1 Wi-Fi: password', {
  step: 'password',
  ssid: 'Home 5G',
});
export const WifiHidden = wifi('1 Wi-Fi: hidden network', {
  step: 'password',
  ssid: '',
});
export const WifiMove = wifi('1 Wi-Fi: move this phone', {
  step: 'move',
  ssid: 'Home 5G',
  secondsLeft: 72,
});
export const WifiDone = wifi('1 Wi-Fi: connected', {
  step: 'done',
  ssid: 'Home 5G',
});
export const WifiElsewhere = wifi('1 Wi-Fi: set up outside Oxidal', {
  step: 'unavailable',
});
export const WifiFailed = wifi('1 Wi-Fi: went back', {
  step: 'choose',
  error:
    'Home 5G was not confirmed in time, so Oxidal went back to its hotspot. Try again.',
});

const effects = (
  name: string,
  packs: Partial<Parameters<typeof RecommendedPacks>[0]> = {},
  stems: Partial<Parameters<typeof StemSplittingSetup>[0]> = {},
  complete = false,
): StoryObj => ({
  name,
  render: () => (
    <Still step="effects" complete={complete} locked={packs.installing}>
      <SetupEffects>
        <RecommendedPacks
          names={PACKS}
          ready={95}
          readyAfter={264}
          total={331}
          onInstall={fn()}
          {...packs}
        />
        <StemSplittingSetup
          programInstalled
          models={MODELS}
          onInstall={fn()}
          onRemove={fn()}
          {...stems}
        />
      </SetupEffects>
    </Still>
  ),
});
export const Effects = effects('2 Effects: nothing installed');
export const EffectsInstalling = effects(
  '2 Effects: installing',
  { installing: true },
  { download: { mode: 'four', done: 62_000_000, total: 168_683_501 } },
);
export const EffectsFailed = effects(
  '2 Effects: failed',
  {
    names: PACKS.slice(1),
    ready: 180,
    error: 'x42 was not installed. Check the internet connection and retry.',
  },
  { error: 'The download was interrupted. Check the internet connection.' },
  true,
);
export const EffectsInstalled = effects(
  '2 Effects: installed',
  { names: [], ready: 264 },
  {
    models: [{ ...MODELS[0]!, installed: true, removable: true }, MODELS[1]!],
  },
  true,
);

const audio = (name: string, state: SetupAudioState): StoryObj => ({
  name,
  render: () => (
    <Still step="audio" complete={state === 'heard'}>
      <SetupAudio
        interfaces={INTERFACES}
        selected="jogg"
        state={state}
        onSelect={fn()}
        onLook={fn()}
        onTest={fn()}
        onHeard={fn()}
      />
    </Still>
  ),
});
export const AudioChoose = audio('3 Audio: choose', 'choose');
export const AudioNone = audio('3 Audio: none found', 'none');
export const AudioPlaying = audio('3 Audio: did you hear it?', 'playing');
export const AudioSilent = audio('3 Audio: not heard', 'silent');
export const AudioFailed = audio('3 Audio: did not start', 'failed');
export const AudioHeard = audio('3 Audio: works', 'heard');

const level = (
  name: string,
  peak: number | null,
  complete = false,
): StoryObj => ({
  name,
  render: () => (
    <Still step="level" complete={complete}>
      <SetupLevel
        value={peak === null ? null : peak - 5}
        peak={peak}
        onAgain={fn()}
      />
    </Still>
  ),
});
export const LevelWaiting = level('4 Level: waiting', null);
export const LevelLow = level('4 Level: too low', -34);
export const LevelGood = level('4 Level: good', -9.4, true);
export const LevelHot = level('4 Level: too hot', -0.8);

const tone = (
  name: string,
  playing: boolean,
  loading?: string,
  error?: string,
): StoryObj => ({
  name,
  render: () => (
    <Still step="tone" complete={playing}>
      <SetupTone
        sounds={STARTERS}
        onPlay={fn()}
        playing={playing}
        loading={loading}
        error={error}
        onLibrary={fn()}
      />
    </Still>
  ),
});
export const Tone = tone('5 Tone: choose', false);
export const TonePlaying = tone('5 Tone: playing', true);
export const ToneLoading = tone('5 Tone: loading', false, 'START-01');
export const ToneError = tone(
  '5 Tone: unavailable',
  false,
  undefined,
  'Go back and choose your audio interface first.',
);

const controller = (
  name: string,
  state: Parameters<typeof SetupController>[0]['state'],
): StoryObj => ({
  name,
  render: () => (
    <Still step="controller" complete={state.step === 'heard'}>
      <SetupController state={state} onAnswer={fn()} onTone={fn()} />
    </Still>
  ),
});
export const ControllerAsk = controller('6 Controller: do you have one?', {
  step: 'ask',
});
export const ControllerNeedsTone = controller('6 Controller: no sound yet', {
  step: 'silent',
});
export const ControllerListening = controller('6 Controller: listening', {
  step: 'listen',
});
export const ControllerQuiet = controller('6 Controller: nothing heard', {
  step: 'listen',
  quiet: true,
});
export const ControllerHeard = controller('6 Controller: heard', {
  step: 'heard',
  name: 'Switch A',
  message: 'CC 16 on channel 1',
});

const end = (
  name: string,
  sound: boolean,
  skipped: SetupStepId[],
): StoryObj => ({
  name,
  render: () => (
    <Still step="end" skipped={skipped}>
      <SetupEnd sound={sound} skipped={skipped} onStep={fn()} onRig={fn()} />
    </Still>
  ),
});
export const EndReady = end('End: ready', true, []);
export const EndSkipped = end('End: some steps skipped', true, [
  'effects',
  'controller',
]);
export const EndNoSound = end('End: no audio interface yet', false, [
  'audio',
  'level',
  'tone',
  'controller',
]);
