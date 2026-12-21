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
    label:
      '1966 Marshall 1962 Bluesbreaker (JTM45) with G12 Alnico - CRUNCH - A2',
    format: 'Full rig (amp + cab)',
    by: '@jane.capture',
    enabled: true,
    namSize: 'Lite',
    fallback: <SpeakerHifi />,
  },
  decorators: [
    (Story) => (
      <div className="focus-rig" data-overview="true">
        <div className="focus-stage" style={{ width: 224 }}>
          <div data-block="amp">
            <button type="button" style={{ width: 224 }}>
              <Story />
            </button>
          </div>
        </div>
      </div>
    ),
  ],
  play: async ({ canvas, args }) => {
    const name = canvas.getByText(args.label);
    const card = canvas.getByRole('button').getBoundingClientRect();
    for (const row of [
      name,
      canvas.getByRole('img'),
      canvas.getByText('NAM · Lite'),
    ]) {
      const bounds = row.getBoundingClientRect();
      await expect(bounds.top).toBeGreaterThanOrEqual(card.top);
      await expect(bounds.bottom).toBeLessThanOrEqual(card.bottom);
    }
    await expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    await expect(getComputedStyle(name).textOverflow).toBe('ellipsis');
    await expect(name.closest('[title]')?.getAttribute('title')).toContain(
      args.label,
    );
  },
};
