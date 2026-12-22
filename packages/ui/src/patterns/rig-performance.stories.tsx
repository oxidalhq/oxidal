// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import {
  type ProcessingChoice,
  RigPerformance,
  type ScreenRequest,
  type ScreenResult,
} from './rig-performance';

type Outcome = 'passes' | 'waits' | 'fails';
const instances = [
  {
    id: 'rhythm',
    name: 'Rhythm',
    rate: '8×',
    blocks: [{ id: 'amp', name: 'Rhythm amp', size: 1 }],
  },
  {
    id: 'lead',
    name: 'Lead',
    rate: '8×',
    blocks: [{ id: 'amp', name: 'Lead amp', size: 1 }],
  },
];

/** Sample figures for 64 frames at 48 kHz. Each option is lighter. */
function sampleResult({ kind, candidate }: ScreenRequest): ScreenResult {
  const p95 = [1290, 1120, 610][candidate] ?? 610;
  const row = {
    revision: 'a',
    scene: 'Verse',
    from: null,
    blocks: 1500,
    p95_us: p95,
    peak_us: p95 * 1.2,
    late: candidate === 0 ? 3 : 0,
    invalid: 0,
    peak_dbfs: -7.2,
    lufs: -25.1,
  };
  return {
    candidate,
    total: kind === 'bank' ? 1 : 3,
    processing: candidate
      ? { enabled: true, nam_size: 1, oversampling: candidate === 1 ? 4 : 2 }
      : { enabled: false },
    rows: [
      row,
      { ...row, scene: 'Solo', from: null, lufs: -23.4 },
      ...(kind === 'bank'
        ? [
            {
              ...row,
              revision: 'b',
              from: 'a',
              scene: null,
              late: 0,
              lufs: null,
            },
          ]
        : []),
    ],
  };
}

function Preview({ outcome = 'passes' }: { outcome?: Outcome }) {
  const [open, setOpen] = useState(true);
  const [choice, setChoice] = useState<ProcessingChoice>({ enabled: false });
  const close = () => setOpen(false);
  const screen = async (request: ScreenRequest, signal: AbortSignal) => {
    await new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), {
        once: true,
      });
      if (outcome !== 'waits') setTimeout(resolve, 150);
    });
    if (outcome === 'fails' && request.candidate === 1)
      throw new Error('The test worker stopped.');
    return sampleResult(request);
  };
  return (
    <div className="grid min-h-dvh content-start justify-items-start gap-3 bg-background p-4 text-foreground">
      <Button onClick={() => setOpen(true)}>Rig performance</Button>
      <p>Rig oversampling: {choice.oversampling ?? 'saved'}</p>
      {open && (
        <RigPerformance
          initial={choice}
          instances={instances}
          stream={{ sample_rate: 48000, period_frames: 64, periods: 4 }}
          bankNames={{ a: 'Night Drive', b: 'Glass Room' }}
          screen={screen}
          audio={close}
          close={close}
          apply={(next) => {
            setChoice(next);
            close();
          }}
        />
      )}
    </div>
  );
}

export default {
  title: 'Rig/Performance',
  component: Preview,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Preview>;
type Story = StoryObj<typeof Preview>;

async function start(canvasElement: HTMLElement, name: string) {
  const body = within(canvasElement.ownerDocument.body);
  const sheet = within(
    await body.findByRole('dialog', { name: 'Rig performance' }),
  );
  await userEvent.click(sheet.getByRole('button', { name: 'Optimise' }));
  await expect(sheet.getByText(/competes for the Pi/)).toBeVisible();
  await userEvent.click(sheet.getByRole('button', { name }));
  return sheet;
}

export const PreviewAnOption: Story = {
  play: async ({ canvasElement }) => {
    const sheet = await start(canvasElement, 'Test this rig');
    await userEvent.click(
      await sheet.findByRole('button', { name: 'Preview in draft' }),
    );
    await expect(
      sheet.getByRole('region', { name: 'Current settings' }),
    ).toHaveTextContent('Late blocks in 2 of 2 checks');
    await userEvent.click(sheet.getByRole('button', { name: 'Apply to rig' }));
    await expect(
      await within(canvasElement).findByText('Rig oversampling: 2'),
    ).toBeVisible();
  },
};

export const CancelTest: Story = {
  args: { outcome: 'waits' },
  play: async ({ canvasElement }) => {
    const sheet = await start(canvasElement, 'Test this rig');
    await expect(
      sheet.getByRole('switch', { name: 'Override rig settings' }),
    ).toBeDisabled();
    await userEvent.click(
      await sheet.findByRole('button', { name: 'Cancel test' }),
    );
    await expect(
      await sheet.findByText('Test cancelled. Nothing changed.'),
    ).toBeVisible();
  },
};

export const TestFails: Story = {
  args: { outcome: 'fails' },
  play: async ({ canvasElement }) => {
    const sheet = await start(canvasElement, 'Test this rig');
    await expect(await sheet.findByRole('alert')).toHaveTextContent(
      'The test worker stopped.',
    );
    await expect(
      sheet.getByRole('region', { name: 'Current settings' }),
    ).toBeVisible();
  },
};

export const BankProblems: Story = {
  play: async ({ canvasElement }) => {
    const sheet = await start(canvasElement, 'Test bank');
    await userEvent.click(
      await sheet.findByRole('button', { name: 'Scenes and transitions (3)' }),
    );
    await expect(sheet.getByText(/Glass Room/)).toHaveTextContent(
      'loudness Missing',
    );
  },
};
