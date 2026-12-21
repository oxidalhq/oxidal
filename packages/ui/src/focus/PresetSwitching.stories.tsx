// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect } from 'storybook/test';

import { Button } from '../components/ui/button';
import { Caption, Eyebrow, Title } from '../components/ui/text';
import type { ChainGraph } from '../lib/chain-graph';
import { ChainCanvas } from '../widgets/chain-canvas';

function route(lead: boolean): ChainGraph {
  return {
    nodes: [
      { id: 'in', kind: 'cap', name: 'IN', col: 0, row: 0 },
      {
        id: 'amp',
        kind: 'block',
        glyph: 'amp',
        name: lead ? 'Brit 800' : 'US Clean',
        col: 1,
        row: 0,
      },
      {
        id: 'effect',
        kind: 'block',
        glyph: lead ? 'delay' : 'reverb',
        name: lead ? 'Echo' : 'Bloom',
        col: 2,
        row: 0,
      },
      { id: 'out', kind: 'cap', name: 'OUT', col: 3, row: 0 },
    ],
    edges: [
      ['in', 'amp'],
      ['amp', 'effect'],
      ['effect', 'out'],
    ],
  };
}
const clean = route(false);
const lead = route(true);

type Scenario = 'slow graph' | 'slow sound' | 'failed load';

// Step the fixture by hand so each ordering is reproducible without timers or a device.
function SwitchPreview({ scenario }: { scenario: Scenario }) {
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const failed = scenario === 'failed load' && step === 1;
  const playingLead = step === 2 || (step === 1 && scenario === 'slow graph');
  const waiting = step === 1 && !failed;
  const message = failed
    ? 'Lead unavailable. Clean is still playing.'
    : waiting
      ? playingLead
        ? 'Lead is playing. Loading its graph…'
        : 'Lead graph ready. Waiting for sound…'
      : step === 2
        ? 'Lead is ready to edit.'
        : 'Clean is ready to edit.';
  return (
    <main className="grid min-h-dvh grid-rows-[auto_minmax(18rem,1fr)_auto] gap-4 p-4 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div aria-live="polite">
          <Eyebrow>Playing</Eyebrow>
          <Title size="lg">{playingLead ? 'Lead' : 'Clean'}</Title>
        </div>
        <Caption>Silent study · {scenario}</Caption>
      </header>
      <section
        className="relative min-w-0"
        aria-label="Signal path"
        aria-busy={playingLead && waiting}
      >
        {playingLead && waiting ? (
          <div className="absolute inset-0 grid place-items-center rounded-lg border border-border">
            <Caption>Waiting for the Lead graph</Caption>
          </div>
        ) : (
          <div className="absolute inset-0">
            <ChainCanvas
              key={playingLead ? 'lead' : 'clean'}
              graph={playingLead ? lead : clean}
              selected={selected}
              onSelect={setSelected}
            />
          </div>
        )}
      </section>
      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
        <p role="status">{message}</p>
        <Button
          variant="outline"
          onClick={() => {
            if (
              !failed &&
              (step === 2 ||
                (waiting ? !playingLead : scenario === 'slow graph'))
            )
              setSelected(null);
            setStep(failed || step === 2 ? 0 : step + 1);
          }}
        >
          {failed || step === 2
            ? 'Reset study'
            : waiting
              ? playingLead
                ? 'Show Lead graph'
                : 'Confirm Lead sound'
              : 'Switch to Lead'}
        </Button>
      </footer>
    </main>
  );
}
const meta = {
  title: 'Focus/Rig/Preset switching',
  component: SwitchPreview,
  parameters: { layout: 'fullscreen' },
  argTypes: { scenario: { control: false } },
} satisfies Meta<typeof SwitchPreview>;
export default meta;
type Story = StoryObj<typeof meta>;
const verifySwitch: NonNullable<Story['play']> = async ({
  canvas,
  userEvent,
  args,
}) => {
  const action = () => canvas.getByRole('button', { name: 'Switch to Lead' });
  await userEvent.click(action());
  await expect(canvas.getByRole('heading')).toHaveTextContent(
    args.scenario === 'slow graph' ? 'Lead' : 'Clean',
  );
  if (args.scenario === 'failed load') {
    await expect(canvas.getByRole('status')).toHaveTextContent(/still playing/);
  } else {
    await userEvent.click(
      canvas.getByRole('button', {
        name: /Show Lead graph|Confirm Lead sound/,
      }),
    );
    await expect(canvas.getByRole('heading')).toHaveTextContent('Lead');
  }
  await userEvent.click(canvas.getByRole('button', { name: 'Reset study' }));
  await expect(canvas.getByRole('heading')).toHaveTextContent('Clean');
};

export const SlowGraph: Story = {
  args: { scenario: 'slow graph' },
  play: verifySwitch,
};
export const SlowSound: Story = {
  args: { scenario: 'slow sound' },
  play: verifySwitch,
};
export const FailedLoad: Story = {
  args: { scenario: 'failed load' },
  play: verifySwitch,
};
