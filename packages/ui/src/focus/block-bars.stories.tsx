// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

import { type Effect, ShapeStudy } from './knob-editor.demo';

const effects: Effect[] = ['echo', 'bloom', 'amp', 'compressor'];

const meta = {
  title: 'Focus/Rig/Knobs or bars',
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div className="mx-auto grid max-w-5xl gap-6 p-4">
      {effects.map((effect) => (
        <ShapeStudy key={effect} effect={effect} />
      ))}
    </div>
  ),
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Compare: Story = {};

/** The keyboard, a typed value and a double tap all set the same bar. */
export const SetABar: Story = {
  render: () => (
    <div className="p-4">
      <ShapeStudy effect="echo" />
    </div>
  ),
  play: async ({ canvasElement, userEvent }) => {
    const bars = within(
      within(canvasElement).getByRole('region', { name: /with bars$/ }),
    );
    const mix = bars.getByRole('slider', { name: /Mix$/ });
    const before = mix.getAttribute('aria-valuetext');
    mix.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(mix).not.toHaveAttribute('aria-valuetext', before);
    await userEvent.click(bars.getByRole('button', { name: /^Type .*Mix/ }));
    await userEvent.keyboard('55{Enter}');
    await expect(mix).toHaveAttribute('aria-valuetext', '55 %');
    // The knobs beside it share the sound.
    await expect(
      within(
        within(canvasElement).getByRole('region', { name: /with knobs$/ }),
      ).getByRole('slider', { name: /Mix$/ }),
    ).toHaveAttribute('aria-valuetext', '55 %');
    // A double tap on the bar itself goes back to the first value.
    await userEvent.dblClick(mix.closest('[data-slot="fader-control"]')!);
    await expect(mix).toHaveAttribute('aria-valuetext', before);
  },
};
