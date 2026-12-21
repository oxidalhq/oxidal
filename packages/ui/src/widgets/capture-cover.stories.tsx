// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { SpeakerHifi } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { ToneBlock } from './capture-cover';

const meta = {
  title: 'Focus/Tones/Capture block',
  component: ToneBlock,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ToneBlock>;
export default meta;

export const LongName: StoryObj<typeof meta> = {
  args: {
    label: '1997 Match Brave 2×12 · Bright input · Volume eight',
    format: 'Full rig (amp + cab)',
    by: '@jane.capture',
    enabled: true,
    namSize: 'Lite',
    fallback: <SpeakerHifi />,
  },
  decorators: [
    (Story) => (
      <div
        style={{ width: 224, height: 114 }}
        className="flex items-center rounded-xl border border-border bg-card p-4 text-card-foreground"
      >
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, args }) => {
    const name = canvas.getByText(args.label);
    await expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    await expect(getComputedStyle(name).textOverflow).toBe('ellipsis');
    await expect(name.closest('[title]')?.getAttribute('title')).toContain(
      args.label,
    );
  },
};
