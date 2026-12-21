// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { FocusAudioRecovery } from '../patterns/focus-audio-recovery';

const meta = {
  id: 'focus-experience-recovery',
  title: 'Focus/Experience/Audio recovery',
  component: FocusAudioRecovery,
  parameters: { layout: 'fullscreen' },
  args: { busy: false, onRetry: fn(), onAudioSetup: fn() },
} satisfies Meta<typeof FocusAudioRecovery>;
export default meta;

export const MissingModel: StoryObj<typeof meta> = {
  args: {
    error:
      'Native instance native-12345678-1234-5678-1234-123456789012: native load failed or runtime exceeded bounds',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText('Technical details'));
    const panel = canvas.getByRole('region', { name: 'Audio recovery' });
    await expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
    await expect(
      canvas.getByRole('button', { name: 'Retry audio' }),
    ).toBeVisible();
    await userEvent.click(canvas.getByText('Technical details'));
  },
};
export const MissedDeadline: StoryObj<typeof meta> = {
  args: { error: 'Audio processing deadline missed' },
};
/**
 * An overload stop of a heavy rig. The rig is still open to edit behind the
 * panel; one quiet line says what the rig asked of this device, with no block
 * on retrying.
 */
export const HeavyRig: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/About 30 TONE3000 blocks/)).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Retry audio' }),
    ).toBeEnabled();
  },
  args: {
    error: 'Rig PCM made no progress for two seconds',
    advice:
      'About 30 TONE3000 blocks play at once. This device carries about 10 at 64 frames. Remove some blocks, or put presets that play in turn into scenes and let the silent ones sleep. Playing is still allowed; if audio stops, the rig stays open to edit.',
  },
};
