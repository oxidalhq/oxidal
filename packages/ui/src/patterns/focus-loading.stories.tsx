// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import {
  FAILED_BANK,
  PREPARING_BANK,
  STARTING_BANK,
} from './bank-progress.fixtures';
import { FocusConnection, FocusLoading } from './focus-loading';

export default {
  title: 'Focus/Experience/Loading',
  component: FocusLoading,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof FocusLoading>;

export const Switching: StoryObj<typeof FocusLoading> = {
  args: {
    label: 'Changing to Midnight Run…',
    detail: 'Waiting for the audio engine…',
  },
};
export const LoadingGraph: StoryObj<typeof FocusLoading> = {
  args: { label: 'Loading signal path…', detail: 'Audio running' },
};

export const Startup: StoryObj<typeof FocusLoading> = {
  args: { label: 'Loading the rig…', startup: true },
};

/** The bank loads before sound starts: the count, the preset and the details. */
export const BankLoading: StoryObj<typeof FocusLoading> = {
  args: {
    label: 'Preparing preset…',
    detail: 'Waiting for the audio engine…',
    bank: { progress: PREPARING_BANK, onOpen: fn() },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByText('Preparing 8/33')).toBeVisible();
    // The count changes often: it stays out of the live region.
    await expect(canvas.getByRole('status')).not.toHaveTextContent('8/33');
    const details = canvas.getByRole('button', {
      name: 'Gapless Bank details',
    });
    await userEvent.click(details);
    const dialog = within(
      await page.findByRole('dialog', { name: 'Gapless Bank' }),
    );
    await userEvent.click(
      dialog.getByRole('button', { name: 'Open Gapless Bank' }),
    );
    await expect(args.bank!.onOpen).toHaveBeenCalledOnce();
  },
};
/** Every preset is ready and the audio interface opens. */
export const BankStartingAudio: StoryObj<typeof FocusLoading> = {
  args: {
    ...BankLoading.args,
    bank: { progress: STARTING_BANK, onOpen: fn() },
  },
};
/** The bank did not load, so its active preset starts on its own. */
export const BankStartingAlone: StoryObj<typeof FocusLoading> = {
  args: {
    ...BankLoading.args,
    bank: {
      progress: { ...FAILED_BANK, playing: undefined },
      onOpen: fn(),
    },
  },
};

export const Reconnecting: StoryObj = {
  render: () => (
    <div className="focus-stage relative min-h-dvh">
      <FocusConnection />
    </div>
  ),
};
