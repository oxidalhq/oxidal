// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from '../components/ui/dialog';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import { insertBlock, moveBlock } from '../lib/chain-graph';
import { ChainCanvas } from '../widgets/chain-canvas';
import { SERIAL } from '../widgets/chain-canvas.fixtures';
import { EdgeLanes } from './edge-lanes';
import { ImportForm, ImportPresetsChoice } from './import-presets-choice';

/**
 * The Rig when audio is not playing, and when a heavy rig is imported. A rig
 * that is stopped or has stopped on its own keeps its preset open: the chain is
 * drawn from the saved file, every + and drag still works, and the changes are
 * a draft that Resume plays. A heavy rig only says so, quietly: a Load reading
 * in the right margin, one plain sentence in the import step, and never a
 * block on adding, editing or playing.
 */
const meta: Meta = {
  id: 'focus-experience-rig-without-audio',
  title: 'Focus/Experience/Rig without audio',
  parameters: { layout: 'fullscreen' },
};
export default meta;

const CHOICES = [
  { glyph: 'od' as const, name: 'Overdrive' },
  { glyph: 'comp' as const, name: 'Compressor' },
  { glyph: 'delay' as const, name: 'Delay' },
  { glyph: 'reverb' as const, name: 'Reverb' },
];

const LOAD_TITLE =
  'About 30 TONE3000 blocks play at once. This device carries about 10 at 64 frames. Remove some blocks, or put presets that play in turn into scenes and let the silent ones sleep. Playing is still allowed; if audio stops, the rig stays open to edit. Open Settings › Audio.';

function Header({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-center gap-3 p-3">
      <span className="pointer-events-auto flex items-center gap-3">
        {children}
      </span>
    </div>
  );
}

/**
 * Audio is stopped. Nothing here needs sound: add a block with the +, drag one
 * to a new place, press Delete. The margins keep their quiet "stopped" note, and
 * the Load reading stays while the player trims.
 */
function Stopped({ heavy }: { heavy: boolean }) {
  const [graph, setGraph] = useState(SERIAL);
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <div className="relative h-screen bg-background pb-16">
      <Header>
        <span className="font-semibold">Warm Hour</span>
        <span className="text-xs text-brand">● Unsaved</span>
        <Button size="sm">Resume</Button>
      </Header>
      <EdgeLanes
        stopped
        figuresFrom={0}
        input={{ level: null, control: <span>IN Telecaster</span> }}
        output={{
          level: null,
          figures: heavy
            ? [
                {
                  label: 'Rig',
                  value: '30 NAM',
                  attention: true,
                  stays: true,
                  title: LOAD_TITLE,
                },
              ]
            : [],
          control: <span>OUT −6.0 dB</span>,
        }}
      />
      <ChainCanvas
        insetSide={196}
        toolbar="none"
        graph={graph}
        selected={selected}
        onSelect={setSelected}
        choices={CHOICES}
        onInsert={(edge, choice) => {
          const id = `n${Date.now()}`;
          setGraph((g) => insertBlock(g, edge, choice, id));
          setSelected(id);
        }}
        onMove={(block, edge) => setGraph((g) => moveBlock(g, block, edge))}
      />
    </div>
  );
}

/** 1.1 A rig that is not playing stays editable, with no banner in the way. */
export const StoppedAndEditable: StoryObj = {
  name: 'Stopped, still editable',
  render: () => <Stopped heavy={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Resume' })).toBeVisible();
    await expect(
      canvas.getAllByRole('button', { name: /Add a block between/ }).length,
    ).toBeGreaterThan(0);
  },
};

/** 1.3 Over what the device carries: Load stays in the margin while stopped. */
export const StoppedAndHeavy: StoryObj = {
  name: 'Stopped, over the guide',
  render: () => <Stopped heavy />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('30 NAM')).toBeVisible();
  },
};

/**
 * 1.2 The chain is drawn from the saved file before the engine reports it.
 * While audio starts each block carries a Loading tag; when the engine
 * reports, the same tiles take their places with the live state and nothing
 * moves.
 */
function FromFile() {
  const [phase, setPhase] = useState<'stopped' | 'starting' | 'reported'>(
    'starting',
  );
  const loading = phase === 'starting';
  return (
    <div className="relative h-screen bg-background pb-16">
      <Header>
        <SegmentedControl
          aria-label="Engine"
          value={phase}
          onValueChange={(value) => setPhase(value as typeof phase)}
        >
          <Segment value="stopped">Stopped</Segment>
          <Segment value="starting">Starting</Segment>
          <Segment value="reported">Ready</Segment>
        </SegmentedControl>
      </Header>
      <ChainCanvas
        insetSide={196}
        toolbar="none"
        graph={SERIAL}
        selected="amp"
        onSelect={() => undefined}
        card={(id) =>
          id === 'in' || id === 'out'
            ? undefined
            : {
                caption: 'TONE3000 · Model',
                load: loading ? 'loading' : undefined,
              }
        }
        readOnlyNote={
          phase === 'reported' ? undefined : 'Drawn from the saved preset file.'
        }
      />
    </div>
  );
}
export const ChainFromTheFile: StoryObj = {
  name: 'Chain drawn from the file, replaced in place',
  render: () => <FromFile />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText('Loading').length).toBeGreaterThan(0);
    await userEvent.click(canvas.getByRole('radio', { name: 'Ready' }));
    await expect(canvas.queryAllByText('Loading')).toHaveLength(0);
  },
};

/** 1.3 Playing a heavy rig: DSP and CPU high, the rig's count beside them, no blocking. */
export const PlayingHeavy: StoryObj = {
  name: 'Playing, over the guide',
  render: () => (
    <div className="relative h-screen bg-background pb-16">
      <Header>
        <span className="font-semibold">Nine amps</span>
        <span className="text-xs text-muted-foreground">
          About 30 TONE3000 blocks play at once. Playing is still allowed.
        </span>
      </Header>
      <EdgeLanes
        playing
        figuresFrom={0}
        input={{
          level: -16,
          figures: [
            { label: 'Input', value: '−12 dBFS', active: true, light: 'on' },
          ],
          control: <span>IN Telecaster</span>,
        }}
        output={{
          level: -10,
          figures: [
            { label: 'Output', value: '−8 dBFS', active: true, light: 'on' },
            { label: 'DSP', value: '96%', active: true, attention: true },
            { label: 'CPU', value: '88%', active: true, attention: true },
            {
              label: 'Rig',
              value: '30 NAM',
              attention: true,
              stays: true,
              title: LOAD_TITLE,
            },
          ],
          control: <span>OUT −6.0 dB</span>,
        }}
      />
      <ChainCanvas
        insetSide={196}
        toolbar="none"
        graph={SERIAL}
        selected="amp"
        onSelect={() => undefined}
      />
    </div>
  ),
};

const NINE = [
  'Ampeg Bass Drive',
  'Bogner Fullstack',
  'Dual Orange Merge',
  'Dumble Spread',
  'Marshall Bluesbreaker',
  'Matchless Crunch',
  'Mesa Pitch Shift',
  'Stereo Crunch Verb',
  'Stereo Fuzz',
];
const HEAVY =
  'About 30 TONE3000 blocks play at once. This device carries about 10 at 64 frames. Remove some blocks, or put presets that play in turn into scenes and let the silent ones sleep. Playing is still allowed; if audio stops, the rig stays open to edit.';

function Choice({
  names = NINE,
  start = 'paths',
  canChoose = true,
  heavy = true,
}: {
  names?: string[];
  start?: ImportForm;
  canChoose?: boolean;
  heavy?: boolean;
}) {
  const [form, setForm] = useState<ImportForm>(start);
  const scenes = canChoose && form === 'scenes';
  const meaning = scenes
    ? 'One preset plays at a time. Each scene takes its preset’s name. The others stay silent but keep using processing time until you prepare sleeping branches in the scene editor.'
    : `All paths play together. Each starts at ${(100 / names.length).toFixed(1)}% level.`;
  return (
    <div className="h-screen bg-background">
      <Dialog open>
        <DialogContent size="lg" aria-describedby={undefined}>
          <DialogHeader
            title={canChoose ? 'Add the presets' : 'Parallel TONE3000 paths'}
          />
          <DialogBody>
            <ImportPresetsChoice
              names={names}
              form={form}
              onForm={setForm}
              canChoose={canChoose}
              note={`${meaning}${heavy ? ` ${HEAVY}` : ''}`}
              onCancel={fn()}
              onAdd={fn()}
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** 1.4a Several presets on an empty rig: parallel paths unless the player picks scenes. */
export const ImportChoiceParallel: StoryObj = {
  name: 'Add several presets: parallel paths',
  render: () => <Choice />,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      body.getByRole('button', { name: 'Add parallel paths' }),
    ).toBeEnabled();
    await expect(
      body.getByRole('radiogroup', { name: 'How the presets play' }),
    ).toBeVisible();
  },
};

/** Scenes: one plays at a time and each is named after its preset. */
export const ImportChoiceScenes: StoryObj = {
  name: 'Add several presets: scenes',
  render: () => <Choice start="scenes" />,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      body.getByRole('button', { name: 'Add as scenes' }),
    ).toBeEnabled();
    await expect(body.getByText(/Scene 1 · Ampeg Bass Drive/)).toBeVisible();
  },
};

/** A rig that already has blocks takes the presets as parallel paths only, and adds nothing heavy-sounding when it fits. */
export const ImportChoiceNotEmpty: StoryObj = {
  name: 'Add presets to a rig with blocks: no choice',
  render: () => (
    <Choice names={NINE.slice(0, 2)} canChoose={false} heavy={false} />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      body.queryByRole('radiogroup', { name: 'How the presets play' }),
    ).toBeNull();
  },
};
