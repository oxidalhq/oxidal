// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Caption, Title } from '../components/ui/text';
import { type EdgeFigure, EdgeLanes } from '../patterns/edge-lanes';
import {
  BeatDisplay,
  EntryTempo,
  type Gap,
  MetronomeButton,
  MetronomePanel,
  MetronomePractice,
  type Trainer,
} from '../patterns/metronome';
import {
  beatFigure,
  defaultAccents,
  type MetronomeSettings,
} from '../patterns/metronome-model';
import { ChainCanvas } from '../widgets/chain-canvas';
import { SERIAL } from '../widgets/chain-canvas.fixtures';
import { CONTROLLERS } from '../widgets/controllers';
import { Footswitches, type StageState } from '../widgets/footswitches';

/**
 * Sprint 24 samples for owner approval. The beat here is simulated in the
 * browser; in the product the device plays the click and reports the bar
 * and beat.
 */
const START: MetronomeSettings = {
  bpm: 96,
  beats: 4,
  unit: 4,
  accents: defaultAccents(4, 4),
  subdivision: 'none',
  swing: 50,
  sound: 'wood',
  level: -12,
  side: 'both',
  visualOnly: false,
  countIn: 1,
};

function useSimulatedBeat(running: boolean, bpm: number, beats: number) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(
      () => setCount((c) => c + 1),
      60000 / Math.max(30, bpm),
    );
    return () => window.clearInterval(timer);
  }, [running, bpm]);
  return {
    bar: Math.floor(count / beats) + 1,
    beat: count % beats,
    reset: () => setCount(0),
  };
}

function Metronome({
  monoOutput = false,
  start = START,
}: {
  monoOutput?: boolean;
  start?: MetronomeSettings;
}) {
  const [settings, setSettings] = useState(start);
  const [running, setRunning] = useState(false);
  const [open, setOpen] = useState(true);
  const { beat, reset } = useSimulatedBeat(
    running,
    settings.bpm,
    settings.beats,
  );
  const toggle = () => {
    reset();
    setRunning(!running);
  };
  return (
    <div className="grid max-w-xl gap-4">
      <div
        role="toolbar"
        aria-label="Rig tools"
        className="flex items-center gap-1 self-start rounded-lg border border-border p-1"
      >
        <MetronomeButton
          running={running}
          bpm={settings.bpm}
          beat={beat}
          accents={settings.accents}
          onToggle={toggle}
          onOpen={() => setOpen(!open)}
        />
      </div>
      {open && (
        <section
          aria-label="Metronome"
          className="grid gap-3 rounded-lg border border-border p-4"
        >
          <Title as="h2" size="sm">
            Metronome
          </Title>
          <MetronomePanel
            settings={settings}
            onChange={setSettings}
            running={running}
            onToggle={toggle}
            beat={beat}
            monoOutput={monoOutput}
            source="Tap"
          />
        </section>
      )}
    </div>
  );
}

function Practice() {
  const target = 140;
  const [trainer, setTrainer] = useState<Trainer>({
    on: true,
    startPercent: 80,
    step: 4,
    everyBars: 4,
  });
  const [gap, setGap] = useState<Gap>({ on: false, play: 2, silent: 2 });
  return (
    <div className="grid max-w-xl gap-3 rounded-lg border border-border p-4">
      <Title as="h2" size="sm">
        Practice
      </Title>
      <MetronomePractice
        target={target}
        current={124}
        trainer={trainer}
        onTrainer={setTrainer}
        gap={gap}
        onGap={setGap}
        timing={{ mean: 8, spread: 12, notes: 32 }}
      />
      <Caption>Sample numbers. The device measures the timing check.</Caption>
    </div>
  );
}

const STAGE: StageState = {
  scene: 'a',
  scenes: [
    { id: 'a', name: 'Verse' },
    { id: 'b', name: 'Chorus' },
  ],
  blocks: {},
  boost: false,
  tuner: false,
  playing: false,
  loop: false,
  bpm: 96,
};

function Perform() {
  const [settings, setSettings] = useState(START);
  const [running, setRunning] = useState(false);
  const [countInBars, setCountInBars] = useState(0);
  const { bar, beat, reset } = useSimulatedBeat(
    running,
    settings.bpm,
    settings.beats,
  );
  const countingIn = running && bar <= countInBars;
  const toggle = () => {
    reset();
    setCountInBars(0);
    setRunning(!running);
  };
  const profile = CONTROLLERS.find((c) => c.id === 'four')!;
  return (
    <div className="grid max-w-3xl gap-4">
      <BeatDisplay
        running={running}
        bar={bar}
        beat={beat}
        accents={settings.accents}
        settings={settings}
        countingIn={countingIn}
        onToggle={toggle}
        onBpm={(bpm) => setSettings({ ...settings, bpm })}
      />
      <Footswitches
        profile={profile}
        state={{ ...STAGE, bpm: settings.bpm, playing: running }}
        onAction={() => undefined}
        overrides={{
          2: {
            tap: {
              label: running ? 'Click on' : 'Click',
              pressed: running,
              run: toggle,
            },
            hold: {
              label: 'Count-in',
              run: () => {
                reset();
                setCountInBars(settings.countIn || 1);
                setRunning(true);
              },
            },
          },
          3: {
            tap: {
              label: `Tempo + · ${settings.bpm}`,
              run: () =>
                setSettings({
                  ...settings,
                  bpm: Math.min(240, settings.bpm + 1),
                }),
            },
            hold: {
              label: 'Tempo −',
              run: () =>
                setSettings({
                  ...settings,
                  bpm: Math.max(40, settings.bpm - 1),
                }),
            },
          },
        }}
      />
      <Caption>
        Switches B and C show the new actions: Click on/off, Count-in and play
        (hold), Tempo up and down. Any switch can learn them.
      </Caption>
    </div>
  );
}

function SetListEntry({ found }: { found?: number }) {
  const [entry, setEntry] = useState({
    bpm: 92 as number | null,
    meter: '6/8',
    countIn: 1 as 0 | 1 | 2,
  });
  return (
    <section
      aria-label="Set-list entry"
      className="grid max-w-xl gap-3 rounded-lg border border-border p-4"
    >
      <div>
        <Title as="h2" size="sm">
          08 · Midnight Run
        </Title>
        <Caption>Clean Verse · version 3 · starts on Verse</Caption>
      </div>
      <EntryTempo {...entry} found={found} onChange={setEntry} />
    </section>
  );
}

/** The Rig with the click running: the margin readout and the chain's pulse. */
function CanvasBeat({
  countIn = 0,
  visualOnly = false,
  running = true,
}: {
  countIn?: number;
  visualOnly?: boolean;
  running?: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const settings = { ...START, visualOnly };
  const counter = useSimulatedBeat(running, settings.bpm, settings.beats);
  const count = (counter.bar - 1) * settings.beats + counter.beat;
  const countingIn = running && counter.bar <= countIn;
  const bar = countingIn ? counter.bar : counter.bar - countIn;
  const figures: EdgeFigure[] = [
    { label: 'Output', value: '−12 dBFS', active: true, light: 'on' },
    { label: 'DSP', value: '31%', active: true },
    { label: 'CPU', value: '18%', active: true },
    ...(running
      ? [
          beatFigure({
            bar,
            beat: counter.beat,
            count,
            countingIn,
            silent: visualOnly,
          }),
        ]
      : []),
    { label: 'Xruns', value: '0' },
  ];
  return (
    <div className="relative h-[34rem] bg-background">
      <ChainCanvas
        graph={SERIAL}
        selected={selected}
        onSelect={setSelected}
        flowing
        toolbar="none"
        insetSide={200}
        beat={
          running
            ? {
                count,
                strong: counter.beat === 0,
                periodMs: 60000 / settings.bpm,
              }
            : null
        }
      />
      <EdgeLanes
        playing
        figuresFrom={700}
        input={{ level: -18 }}
        output={{ level: -12, figures }}
      />
    </div>
  );
}

const meta = {
  id: 'focus-metronome',
  title: 'Focus/Rehearsal/Metronome',
  parameters: { layout: 'padded' },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const RigButtonAndPanel: Story = {
  name: 'Rig button and panel',
  render: () => <Metronome />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    const button = c.getByRole('button', { name: /Metronome off, 96 BPM/ });
    await userEvent.click(button);
    await expect(
      c.getByRole('button', { name: /Metronome on, 96 BPM/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(c.getByRole('button', { name: 'Faster by 1 BPM' }));
    await expect(
      c.getByRole('button', { name: /Metronome on, 97 BPM/ }),
    ).toBeVisible();
    await userEvent.click(c.getByRole('button', { name: 'Stop click' }));
  },
};

export const OddMeter: Story = {
  name: 'Odd meter accents',
  render: () => <Metronome />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole('radio', { name: '7/8' }));
    await userEvent.click(c.getByRole('radio', { name: '3+2+2' }));
    await expect(
      c.getByRole('button', { name: 'Beat 4, Strong' }),
    ).toBeVisible();
    await userEvent.click(c.getByRole('button', { name: 'Beat 2, Normal' }));
    await expect(c.getByRole('button', { name: 'Beat 2, Soft' })).toBeVisible();
  },
};

export const MonoOutput: Story = {
  name: 'Mono output',
  render: () => <Metronome monoOutput />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole('radio', { name: 'Left only' }));
    await expect(c.getByRole('radio', { name: 'Left only' })).toBeChecked();
    await expect(c.getByText(/keeps it in your ear only/)).toBeVisible();
  },
};

export const PracticeTools: Story = {
  name: 'Practice',
  render: () => <Practice />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.getByText(/Starts at 112 BPM/)).toBeVisible();
    await expect(c.getByText('8 ms late')).toBeVisible();
    await userEvent.click(c.getByRole('switch', { name: 'Gap click' }));
    await expect(c.getByRole('switch', { name: 'Gap click' })).toBeChecked();
  },
};

export const PerformBeat: Story = {
  name: 'Perform',
  render: () => <Perform />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole('button', { name: /Tempo \+ · 96/ }));
    await expect(
      c.getByRole('button', { name: /Tempo \+ · 97/ }),
    ).toBeVisible();
    await userEvent.click(c.getByRole('button', { name: 'Start click' }));
    await expect(c.getByRole('button', { name: 'Stop click' })).toBeVisible();
    await userEvent.click(c.getByRole('button', { name: 'Stop click' }));
  },
};

export const SongTempo: Story = {
  name: 'Set-list entry tempo',
  render: () => <SetListEntry />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.getByText('Song tempo')).toBeVisible();
    await userEvent.click(
      c.getByRole('switch', { name: 'Use a tempo for this song' }),
    );
    await expect(c.queryByText('Song tempo')).toBeNull();
  },
};

/** The backing track was analysed, so its tempo is offered, never applied. */
export const SongTempoFound: Story = {
  name: 'Set-list entry, tempo found in the track',
  render: () => <SetListEntry found={96.5} />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(
      c.getByRole('slider', { name: /^Song tempo/ }),
    ).toHaveAttribute('aria-valuenow', '92');
    await userEvent.click(c.getByRole('button', { name: 'Use 96.5' }));
    await expect(
      c.getByRole('slider', { name: /^Song tempo/ }),
    ).toHaveAttribute('aria-valuenow', '96.5');
    await expect(c.queryByRole('button', { name: 'Use 96.5' })).toBeNull();
  },
};

/** After one press of Tap; the next press sets the tempo. */
export const TapAgain: Story = {
  name: 'Tap switch after one press',
  render: () => (
    <Footswitches
      profile={CONTROLLERS.find((c) => c.id === 'four')!}
      state={{ ...STAGE, bpm: 96, tapAgain: true }}
      onAction={() => {}}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/Tap again/)).toBeVisible();
  },
};

export const Phone: Story = {
  render: () => <Metronome />,
  globals: { viewport: { value: 'foldCover' } },
};

export const PhonePerform: Story = {
  name: 'Phone · Perform',
  render: () => <Perform />,
  globals: { viewport: { value: 'iphone16' } },
};

export const CanvasPulse: Story = {
  name: 'Rig canvas: margin readout and pulse',
  render: () => <CanvasBeat />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(await c.findByText(/^Bar 1 · /)).toBeInTheDocument();
    await expect(
      canvasElement.querySelector('[data-slot=chain-canvas][data-beat]'),
    ).not.toBeNull();
  },
};

export const CanvasStopped: Story = {
  name: 'Rig canvas: click off',
  render: () => <CanvasBeat running={false} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByText(/^Bar /)).toBeNull();
    await expect(
      canvasElement.querySelector('[data-slot=chain-canvas][data-beat]'),
    ).toBeNull();
  },
};

export const CanvasCountIn: Story = {
  name: 'Rig canvas: count-in',
  render: () => <CanvasBeat countIn={1} />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(await c.findByText(/^Count-in 1 · /)).toBeInTheDocument();
  },
};

export const CanvasVisualOnly: Story = {
  name: 'Rig canvas: visual only',
  render: () => <CanvasBeat visualOnly />,
};

export const PhoneCanvas: Story = {
  name: 'Phone · Rig canvas',
  render: () => <CanvasBeat />,
  globals: { viewport: { value: 'iphone16' } },
};
