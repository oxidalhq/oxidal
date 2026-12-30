// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import type { BankProgress } from '../lib/bank-progress';
import { BankDetails } from './bank-progress';
import {
  FAILED_BANK,
  PREPARING_BANK,
  READY_BANK,
  sampleBank,
} from './bank-progress.fixtures';
import { EdgeLanes } from './edge-lanes';
import {
  arrangeFigures,
  matchFigure,
  rigContextFigures,
  rigFigures,
} from './rig-figures';
import {
  EvenOutPresetPanel,
  OutputModePicker,
  RigLevelDetails,
} from './rig-levels';
import { usePerformancePreview } from './rig-performance.demo';

function Preview({
  hot = false,
  scale = 1,
  status = 'factory',
  loading,
  outside = false,
  stopped = false,
}: {
  hot?: boolean;
  scale?: number;
  status?: 'factory' | 'imported' | 'modified' | 'pending' | 'unmeasured';
  loading?: BankProgress;
  /** The preset you hear is not in the bank. */
  outside?: boolean;
  stopped?: boolean;
}) {
  const [mono, setMono] = useState(false);
  const mode = mono ? 'Summed mono' : 'Stereo';
  const { left, right } = rigFigures(-18.4, hot ? -1 : -12.4, {
    mode: {
      value: mode,
      details: <OutputModePicker mode={mode} onChange={setMono} />,
    },
    sceneName: status === 'imported' ? undefined : 'Brutal',
    autoScene: {
      value: 'A again → Rigs',
      title: 'Chocolate 1 · 01 · Scenes. Press A again for rigs.',
    },
    activeScene:
      status === 'imported' ? 0 : { position: 1, total: 4, name: 'Brutal' },
    offset: 0,
    readings: {
      dsp: { p95: hot ? 0.94 : 0.42, peak: hot ? 0.99 : 0.58 },
      cpu: hot ? 91 : 31,
      ram: { used: 38, total: 100 },
      temperature: hot ? 79 : 52,
      clips: hot ? 2 : 0,
      xruns: hot ? 12 : 0,
    },
  });
  left.push(
    {
      label: 'Rig',
      value: '4 NAM · 3 FX',
      title:
        'On this rig, bypassed blocks included: 4 NAMs, 1 IR and 3 effects.',
    },
    {
      label: 'MIDI',
      value: 'Chocolate',
      light: 'on',
      title: 'Chocolate connected.',
    },
  );
  const bank = loading
    ? READY_BANK.presets.map(({ id }) => id)
    : ['a', 'b', 'c', 'd'];
  left.push(
    ...rigContextFigures({
      source:
        status === 'factory'
          ? 'Oxidal'
          : status === 'imported'
            ? 'TONE3000'
            : 'Mine',
      native: true,
      lv2: status !== 'imported',
      revision: outside ? 'outside' : loading ? bank[4] : 'b',
      bank,
      prepared: outside ? [] : bank.map((revision) => ({ revision })),
      loading,
    }),
  );
  const slot = left.find((figure) => figure.label === 'Gapless Bank');
  if (slot && loading) {
    slot.details = (
      <BankDetails
        progress={loading}
        summary={loading.state === 'ready'}
        onRetry={() => undefined}
      />
    );
    slot.onOpen = () => undefined;
  }
  const [matched, setMatched] = useState(false);
  const [copied, setCopied] = useState(false);
  const factory = status === 'factory' && !copied;
  const modified = status === 'modified';
  const pending = status === 'pending' && !matched;
  const reading =
    modified || pending || (!matched && status === 'unmeasured')
      ? undefined
      : {
          lufs: hot ? -41 : -19.5,
          offset_db: hot ? 12 : matched || status === 'factory' ? -5.5 : 0,
        };
  const level = matchFigure({ reading, factory, modified, pending });
  level.details = (
    <RigLevelDetails
      reading={reading}
      save={factory ? () => setCopied(true) : undefined}
      inspect={factory ? undefined : async () => (hot ? -41 : -19.5)}
    >
      {!factory && !modified && (
        <EvenOutPresetPanel
          pending={false}
          running={false}
          measure={() => setMatched(true)}
          preset={{ kind: 'rig', id: 'demo' }}
        />
      )}
    </RigLevelDetails>
  );
  const performance = usePerformancePreview(64);
  right.splice(1, 0, level, ...performance.figures);
  const sides = arrangeFigures({ left, right });
  return (
    <div className="relative h-dvh bg-background text-foreground">
      {performance.sheet}
      <EdgeLanes
        input={{ level: -18.4, figures: sides.left }}
        output={{ level: hot ? -1 : -12.4, figures: sides.right }}
        playing={!stopped}
        stopped={stopped}
        figureBackdrop
        figuresFrom={0}
        figureScale={scale}
      />
    </div>
  );
}
export default {
  title: 'Rig/Telemetry',
  component: Preview,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Preview>;
type Story = StoryObj<typeof Preview>;
export const Normal: Story = {
  play: async ({ canvasElement }) => {
    if (window.innerHeight <= 560) return;
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'Gapless Bank 2 of 4' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Source Oxidal · Hybrid' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Scenes 1 of 4 – Brutal' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Auto Scene A again → Rigs' }),
    ).toBeVisible();
    const button = canvas.getByRole('button', { name: /Rig level Reference/ });
    await userEvent.click(button);
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByRole('dialog', { name: 'Rig level' }),
    ).toHaveTextContent('−25 LUFS');
    await userEvent.keyboard('{Escape}');
  },
};
export const OutputMode: Story = {
  play: async ({ canvasElement }) => {
    if (window.innerHeight <= 560) return;
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Output mode Stereo' }),
    );
    const dialog = within(
      await body.findByRole('dialog', { name: 'Output mode' }),
    );
    await userEvent.click(dialog.getByRole('button', { name: 'Mono' }));
    await expect(dialog.getByRole('button', { name: 'Mono' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(
      canvas.getByRole('button', { name: 'Output mode Summed mono' }),
    ).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Stereo' }));
    await userEvent.keyboard('{Escape}');
    await expect(
      canvas.getByRole('button', { name: 'Output mode Stereo' }),
    ).toBeVisible();
  },
};
export const UnderLoad: Story = { args: { hot: true } };
export const LargeLabels: Story = { args: { scale: 1.6 } };

export const Imported: Story = {
  args: { status: 'imported' },
  play: async ({ canvasElement }) => {
    if (window.innerHeight <= 560) return;
    await expect(
      within(canvasElement).getByRole('button', { name: 'Scenes 0' }),
    ).toBeVisible();
  },
};
export const Performance: Story = {
  play: async ({ canvasElement }) => {
    if (window.innerHeight <= 560) return;
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Processing Mixed · 2×' }),
    );
    const sheet = within(
      await body.findByRole('dialog', { name: 'Rig performance' }),
    );
    await expect(sheet.getByText(/1.33 ms per period/)).toBeVisible();
    await userEvent.click(
      sheet.getByRole('switch', { name: 'Override rig settings' }),
    );
    await userEvent.click(sheet.getByRole('combobox', { name: 'Rig A2 size' }));
    await userEvent.click(await body.findByRole('option', { name: 'Lite' }));
    await userEvent.click(sheet.getByRole('button', { name: 'Apply to rig' }));
    await expect(
      await canvas.findByRole('button', { name: 'Processing Lite · 2×' }),
    ).toBeVisible();
  },
};

/** Opens the details of the Gapless Bank reading, and leaves them open. */
const openBank =
  (reading: string, words: RegExp): Story['play'] =>
  async ({ canvasElement }) => {
    if (window.innerHeight <= 560) return;
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: reading }),
    );
    const dialog = within(
      await body.findByRole('dialog', { name: 'Gapless Bank' }),
    );
    await expect(dialog.getByText(words)).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Open Gapless Bank' }),
    ).toBeVisible();
  };
export const BankPreparing: Story = {
  args: { loading: PREPARING_BANK },
  play: openBank('Gapless Bank Preparing 8/33', /Preparing Beefy Blues/),
};
export const BankReady: Story = {
  args: { loading: READY_BANK },
  play: openBank('Gapless Bank 5 of 32', /32 presets loaded in 4.8 s/),
};
/** One preset from the Library plays on its own. The bank stays saved. */
export const BankOutside: Story = {
  args: {
    outside: true,
    loading: sampleBank('ready', 1, 1, { elapsedMs: 700, playing: 'rig-1' }),
  },
  play: openBank('Gapless Bank Outside · 32', /1 preset loaded in 0.7 s/),
};
export const BankNotLoaded: Story = {
  args: { loading: FAILED_BANK },
  play: openBank(
    'Gapless Bank Not loaded, needs attention',
    /Could not load Blue Hammer/,
  ),
};
export const BankNotLoadedLargeLabels: Story = {
  args: { loading: FAILED_BANK, scale: 1.6 },
};
/** With audio stopped, the reading that explains it stays. */
export const BankNotLoadedStopped: Story = {
  args: { loading: { ...FAILED_BANK, playing: undefined }, stopped: true },
};
export const Modified: Story = { args: { status: 'modified' } };
export const Pending: Story = { args: { status: 'pending' } };
export const Unmeasured: Story = { args: { status: 'unmeasured' } };
