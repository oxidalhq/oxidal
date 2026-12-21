// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { MidiPrograms, MidiProgramToggle } from './preset-steps';
const meta: Meta = {
  id: 'widgets-preset-midi-program-numbers',
  title: 'Shared/Widgets/Preset MIDI program numbers',
};
export default meta;
function RepeatedPreset() {
  const [shown, setShown] = useState(false);
  return (
    <div className="grid gap-2">
      <MidiProgramToggle shown={shown} onChange={setShown} />
      <div>Rhythm section {shown && <MidiPrograms positions={[0, 130]} />}</div>
    </div>
  );
}
export const SetList: StoryObj = {
  render: () => <RepeatedPreset />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'MIDI PC numbers' }),
    );
    await expect(canvas.getByText('PC 0, Bank 1 · PC 2')).toBeVisible();
  },
};
