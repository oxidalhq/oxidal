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
