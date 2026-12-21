// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { EdgeLane } from '../patterns/edge-lanes';
import {
  PresetBufferOffer,
  ReviewPresetBuffer,
} from '../patterns/preset-buffer';
import { PreviewPreferences } from './rig-preferences.demo';

const meta = {
  title: 'Focus/Experience/Rig preferences',
  component: PreviewPreferences,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <div className="mx-auto w-full max-w-xs">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PreviewPreferences>;
export default meta;
export const SwitchingAndLevels: StoryObj<typeof meta> = {
  args: { compare: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const choice = canvas.getByRole('combobox', { name: 'Side labels' });
    const previous = (choice as HTMLSelectElement).value;
    const wasAuto =
      canvas
        .getByRole('button', { name: 'Auto-discard' })
        .getAttribute('aria-pressed') === 'true';
    try {
      await userEvent.click(
        canvas.getByRole('button', { name: 'Auto-discard' }),
      );
      await expect(
        canvas.getByRole('button', { name: 'Auto-discard' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await userEvent.selectOptions(choice, 'Custom');
      await expect(
        canvas.getByRole('slider', { name: 'Custom side label size' }),
      ).toBeVisible();
      await userEvent.click(
        canvas.getByRole('button', { name: 'Even out this preset' }),
      );
      await expect(canvas.getByText('Measured 4 of 4')).toBeVisible();
      await userEvent.click(
        canvas.getByRole('button', { name: 'Prepare matched A/B' }),
      );
      await userEvent.click(canvas.getByRole('button', { name: 'B · Edited' }));
      await expect(
        canvas.getByRole('button', { name: 'B · Edited' }),
      ).toHaveAttribute('aria-pressed', 'true');
    } finally {
      await userEvent.click(
        canvas.getByRole('button', { name: wasAuto ? 'Auto-discard' : 'Ask' }),
      );
      await userEvent.selectOptions(choice, previous);
    }
  },
};
export const BottomBar: StoryObj<typeof meta> = { args: { button: true } };
function BufferReview() {
  const [review, show] = useState(false);
  const [frames, setFrames] = useState(96);
  if (review)
    return (
      <PresetBufferOffer
        name="All-Night Atlas"
        frames={256}
        useBuffer={() => {
          setFrames(256);
          show(false);
        }}
        dismiss={() => show(false)}
      />
    );
  return frames === 256 ? (
    <p>256 samples selected</p>
  ) : (
    <ReviewPresetBuffer frames={256} review={() => show(true)} />
  );
}
export const BufferRecommendation: StoryObj<typeof meta> = {
  render: () => <BufferReview />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Review 256 samples in Audio' }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Use 256 samples' }),
    );
    await expect(canvas.getByText('256 samples selected')).toBeVisible();
  },
};

export const DisconnectedMidi: StoryObj<typeof meta> = {
  render: () => (
    <div className="relative h-72">
      <EdgeLane
        side="left"
        level={-18}
        peak={-6}
        figureBackdrop
        figureScale={1.75}
        figures={[
          { label: 'Scene trim', value: '−6.0 dB' },
          {
            label: 'MIDI',
            value: 'Not connected',
            light: 'off',
            attention: true,
            onOpen: () => {},
          },
        ]}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const midi = canvas.getByRole('button', { name: /MIDI Not connected/ });
    await userEvent.hover(midi);
    await expect(midi).toHaveStyle({ backgroundColor: 'rgba(0, 0, 0, 0)' });
    const value = canvas.getByText('Not connected');
    await expect(value).toHaveStyle({ paintOrder: 'stroke' });
    await expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(
      canvasElement.getBoundingClientRect().right,
    );
  },
};

export const Spillover: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = (name: string) => canvas.getByRole('button', { name });
    await userEvent.click(button('Preserve'));
    await userEvent.click(button('Cancel'));
    await expect(button('Cut')).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(button('Preserve'));
    await userEvent.click(button('Apply and reload'));
    await expect(button('Preserve')).toHaveAttribute('aria-pressed', 'true');
    await expect(
      canvas.queryByText('Apply and reload'),
    ).not.toBeInTheDocument();
  },
};
