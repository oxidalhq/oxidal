// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ComponentProps, useEffect, useState } from 'react';
import { expect, waitFor, within } from 'storybook/test';

import { KnobBody } from './knob-editor.demo';
import { KnobView } from './knob-view';
import { RigFocus } from './rig-workspace';

// Holds each block's settings back for a moment, as a slow device would.
function SlowKnobs(props: ComponentProps<typeof KnobBody>) {
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setLoading(false), 1500);
    return () => window.clearTimeout(timer);
  }, []);
  return <KnobBody {...props} loading={loading} />;
}

const meta = {
  title: 'Focus/Rig/Signal path with audiocn',
  parameters: { layout: 'fullscreen' },
  render: () => (
    <KnobView.Provider
      value={(props) => <KnobBody key={props.model.id} {...props} />}
    >
      <RigFocus />
    </KnobView.Provider>
  ),
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Interactive: Story = {};
export const Phone: Story = { globals: { viewport: { value: 'iphone16' } } };
/** The block panel with wide bars in place of knobs, to compare. */
export const BlockBars: Story = {
  render: () => (
    <KnobView.Provider
      value={(props) => (
        <KnobBody key={props.model.id} shape="bar" {...props} />
      )}
    >
      <RigFocus />
    </KnobView.Provider>
  ),
};
export const ParallelPaths: Story = {
  render: () => (
    <KnobView.Provider
      value={(props) => <KnobBody key={props.model.id} {...props} />}
    >
      <RigFocus example="splits" />
    </KnobView.Provider>
  ),
};
export const Stage: Story = {
  render: () => (
    <KnobView.Provider
      value={(props) => <KnobBody key={props.model.id} {...props} />}
    >
      <RigFocus example="perform" />
    </KnobView.Provider>
  ),
};

/** Opening a block whose settings take 1.5 seconds to arrive (simulated). */
export const LoadingABlock: Story = {
  render: () => (
    <KnobView.Provider
      value={(props) => <SlowKnobs key={props.model.id} {...props} />}
    >
      <RigFocus />
    </KnobView.Provider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const skeleton = await canvas.findByTestId('knob-skeleton');
    const panel = skeleton.closest('section')!;
    const before = panel.getBoundingClientRect().height;
    await waitFor(() => expect(skeleton).not.toBeInTheDocument(), {
      timeout: 5000,
    });
    // Nothing around the knobs moves when they replace the skeleton.
    await expect(
      Math.abs(panel.getBoundingClientRect().height - before),
    ).toBeLessThan(1);
  },
};

/** Move a block between paths and set its path's level and polarity. */
export const Routing: Story = {
  ...ParallelPaths,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const card = [
      ...canvasElement.querySelectorAll<HTMLElement>('[data-block] > button'),
    ].find((b) => b.textContent.includes('Plexi 50'))!;
    await userEvent.click(card);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Routing' }),
    );
    const panel = canvas.getByRole('region', { name: 'Routing' });
    const tool = within(panel);
    // The block being moved is never hidden by the panel.
    await waitFor(() => {
      const block = card.getBoundingClientRect();
      const at = panel.getBoundingClientRect();
      void expect(block.bottom <= at.top || block.right <= at.left).toBe(true);
    });
    // The panel stays open while a block is moved and its path is changed.
    await userEvent.click(tool.getByRole('button', { name: 'Path below' }));
    await expect(
      tool.getByRole('button', { name: 'Path above' }),
    ).toBeEnabled();
    await userEvent.click(tool.getByRole('button', { name: 'Path above' }));
    const invert = tool.getByRole('button', { name: /^Invert path 1/ });
    await userEvent.click(invert);
    await expect(invert).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(tool.getByRole('button', { name: /^More for path/ }));
    await userEvent.click(
      await body.findByRole('menuitem', { name: 'Copy this path' }),
    );
    await userEvent.click(canvas.getByRole('button', { name: /^Undo/ }));
    await expect(invert).toHaveAttribute('aria-pressed', 'true');
    // Closing it leaves the block clear of the block panel.
    await userEvent.click(tool.getByRole('button', { name: 'Close tools' }));
    const editor = canvasElement.querySelector('.rf-floating')!;
    await waitFor(() => {
      const block = card.getBoundingClientRect();
      const at = editor.getBoundingClientRect();
      void expect(block.bottom <= at.top || block.right <= at.left).toBe(true);
    });
  },
};

/** The tools come first; the click's level is set only in the metronome. */
export const ToolsAndMetronome: Story = {
  render: () => (
    <KnobView.Provider
      value={(props) => <KnobBody key={props.model.id} {...props} />}
    >
      <RigFocus example="show" />
    </KnobView.Provider>
  ),
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Tools' }));
    const panel = canvas.getByRole('region', { name: 'Tools' });
    await userEvent.type(
      within(panel).getByRole('searchbox', { name: 'Find a tool' }),
      'spillover',
    );
    await expect(
      within(panel).getByRole('button', { name: 'Rig preferences' }),
    ).toBeVisible();
    await userEvent.clear(within(panel).getByRole('searchbox'));
    await userEvent.click(
      within(panel).getByRole('button', { name: 'Player' }),
    );
    const player = canvas.getByRole('region', { name: 'Player' });
    await expect(
      within(player).queryByRole('slider', { name: 'Click level' }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      within(player).getByRole('button', { name: 'Metronome' }),
    );
    const metronome = within(canvas.getByRole('region', { name: 'Metronome' }));
    await expect(
      metronome.getByRole('slider', { name: 'Click level' }),
    ).toBeVisible();
    await userEvent.click(
      metronome.getByRole('button', { name: 'Faster by 1 BPM' }),
    );
    await userEvent.click(metronome.getByRole('button', { name: 'Back' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Player' }));
    await expect(canvas.getByText('Song click · 121 BPM')).toBeVisible();
  },
};
