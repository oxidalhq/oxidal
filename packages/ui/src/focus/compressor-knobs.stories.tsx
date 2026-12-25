// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';

import { EffectStudy } from './knob-editor.demo';

const meta = {
  title: 'Focus/Rig/Compressor Knobs',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const NowAndKnobs: Story = {
  render: () => <EffectStudy effect="compressor" compare />,
};
export const KnobsOnPhone: Story = {
  render: () => <EffectStudy effect="compressor" />,
};
