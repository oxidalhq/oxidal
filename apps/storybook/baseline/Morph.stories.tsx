// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState } from 'react';
import { expect, within } from 'storybook/test';

import type {
  MorphProfile,
  MorphStatus,
} from '../../web/src/generated/contract';
import { MorphPanel } from '../../web/src/MorphPanel';

const meta = {
  title: 'Focus/Rig/Morph',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;

/** Browser animation for the preview only. The worker measures actual audio frames. @see docs/morph.md */
function Preview({ numberFields = false }: { numberFields?: boolean }) {
  const [p, set] = useState<MorphProfile>({
    revision: 'demo',
    base: 'beef',
    target: 'lead',
    mode: 'positions',
    rise_ms: 1200,
    fall_ms: 2000,
    steps: 4,
    binding: { input: 'Chocolate 1', channel: 1, program: true, number: 8 },
  });
  const [live, show] = useState<MorphStatus | null>(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const [notice, say] = useState('');
  return (
    <main className="mx-auto grid max-w-md gap-3 p-4">
      <h1 className="text-lg font-semibold">Morph</h1>
      <p className="text-sm text-muted-foreground">
        Beefy Blues Stack Dual · Preview without audio. Try Freeze to hold the
        mix mid-sweep.
      </p>
      <MorphPanel
        profile={p}
        scenes={[
          { id: 'beef', name: 'Beef' },
          { id: 'lead', name: 'Lead' },
          { id: 'push', name: 'Push' },
        ]}
        inputs={['Chocolate 1', 'MIDI Captain']}
        onChange={set}
        busy={false}
        numberFields={numberFields}
        live={live}
        onSave={(clear) =>
          say(clear ? 'Cleared in preview' : 'Saved in preview')
        }
        onMove={(g) => {
          const value = live?.position ?? 0;
          cancelAnimationFrame(frame.current);
          const old = live?.destination ?? 0;
          const freeze = g.kind === 'freeze' && old !== value;
          const destination =
            g.kind === 'set'
              ? g.position
              : g.kind === 'gate'
                ? Number(g.down)
                : g.kind === 'step'
                  ? old === 1
                    ? 0
                    : Math.min(
                        1,
                        (Math.floor(old * g.steps + 1e-8) + 1) / g.steps,
                      )
                  : g.kind === 'freeze'
                    ? freeze
                      ? value
                      : Number(value === 0 || (!live?.rising && value < 1))
                    : Number(old < 0.5);
          const rising = freeze ? !!live?.rising : destination > value;
          const span =
            g.kind === 'set'
              ? 0
              : Math.abs(destination - value) *
                (rising ? p.rise_ms : p.fall_ms);
          const start = performance.now();
          const animate = (now: number) => {
            const t = span ? Math.min(1, Math.max(0, (now - start) / span)) : 1;
            show({
              base: p.base,
              target: p.target,
              rising,
              destination,
              position:
                t === 1 ? destination : value + (destination - value) * t,
            });
            if (t < 1) frame.current = requestAnimationFrame(animate);
          };
          animate(start);
        }}
      />
      <span role="status">{notice}</span>
    </main>
  );
}
export const Footswitch: StoryObj<typeof meta> = {
  render: () => <Preview />,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: '67%' }));
    await expect(
      canvas.getByRole('slider', { name: 'Morph position' }),
    ).toHaveAttribute('aria-valuenow', '67');
    await userEvent.click(canvas.getByRole('button', { name: '0%' }));
    await expect(
      canvas.getByRole('slider', { name: 'Morph position' }),
    ).toHaveAttribute('aria-valuenow', '0');
  },
};

/** Proposed: the MIDI channel and program number as fields instead of sliders. */
export const NumberFields: StoryObj<typeof meta> = {
  render: () => <Preview numberFields />,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'Lower Channel' }),
    ).toBeDisabled();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Raise Channel' }),
    );
    await expect(
      canvas.getByRole('slider', { name: 'Channel' }),
    ).toHaveAttribute('aria-valuenow', '2');
    await userEvent.click(
      canvas.getByRole('button', { name: 'Raise First program' }),
    );
    await expect(canvas.getByText('Uses 9 to 12')).toBeVisible();
  },
};
