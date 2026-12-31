// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { BankDetails } from './bank-progress';
import {
  FAILED_BANK,
  PREPARING_BANK,
  READY_BANK,
  sampleBank,
  STARTING_BANK,
} from './bank-progress.fixtures';

/**
 * What opens from the Gapless Bank reading, the bank button and the loading
 * cover. The bank loads in one go before sound starts, so there is no pause
 * and no reordering here. Each state has a symbol and a word.
 */
const meta = {
  id: 'patterns-bank-loading',
  title: 'Shared/Patterns/Bank loading',
  component: BankDetails,
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div className="w-80 max-w-[calc(100vw-2rem)]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof BankDetails>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Preparing: Story = {
  args: { progress: PREPARING_BANK },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText('8 of 33 ready. Preparing Beefy Blues Stack Dual 2.'),
    ).toBeVisible();
    const rows = canvas.getAllByRole('listitem');
    await expect(rows).toHaveLength(33);
    await expect(rows[0]).toHaveTextContent(/Ready$/);
    await expect(rows[8]).toHaveTextContent(/Preparing$/);
    await expect(rows[9]).toHaveTextContent(/Waiting$/);
    await expect(canvas.queryByRole('button')).toBeNull();
    // A long bank scrolls inside, and the keyboard reaches it.
    const list = canvas.getByRole('list', { name: 'Presets in loading order' });
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
    await expect(list.scrollWidth).toBe(list.clientWidth);
    await userEvent.tab();
    await expect(list).toHaveFocus();
  },
};

export const StartingAudio: Story = { args: { progress: STARTING_BANK } };

export const Ready: Story = {
  args: { progress: READY_BANK },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('32 presets loaded in 4.8 s.')).toBeVisible();
    await expect(canvas.getAllByRole('listitem')[4]).toHaveTextContent(
      /Playing$/,
    );
  },
};

const switchTo = fn();
/** The same presets as buttons: a press plays one and the list stays open. */
export const ReadyToSwitch: Story = {
  args: {
    progress: READY_BANK,
    switching: {
      ids: new Set(READY_BANK.presets.slice(0, -1).map((p) => p.id)),
      to: switchTo,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    switchTo.mockClear();
    const rows = canvas.getAllByRole('listitem');
    const playing = within(rows[4]!).getByRole('button');
    await expect(playing).toBeDisabled();
    await expect(playing).toHaveAttribute('aria-current', 'true');
    const first = within(rows[0]!).getByRole('button');
    await expect(first.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44,
    );
    await userEvent.click(first);
    await expect(switchTo).toHaveBeenCalledWith(READY_BANK.presets[0]!.id);
    // One that is not in memory stays a plain row.
    await expect(within(rows.at(-1)!).queryByRole('button')).toBeNull();
  },
};

/** The active preset plays alone; Try again loads the whole bank. */
export const NotLoaded: Story = {
  args: { progress: FAILED_BANK, onRetry: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Could not load Blue Hammer/)).toBeVisible();
    const rows = canvas.getAllByRole('listitem');
    await expect(rows[0]).toHaveTextContent(/Playing$/);
    await expect(rows[1]).toHaveTextContent(/Not loaded$/);
    // Nothing waits its turn once loading has stopped.
    await expect(rows[2]).toHaveTextContent(/Not loaded$/);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

/** The device did not say which preset it was, so none is blamed. */
export const NotLoadedUnknownPreset: Story = {
  args: {
    progress: sampleBank('failed', 0, 4, {
      elapsedMs: 60_000,
      failure:
        'Could not load the bank. The device took too long to answer. Try again in a moment.',
      presets: sampleBank('idle', 0, 4).presets,
    }),
    onRetry: fn(),
  },
};

export const NotLoadedUnderProtect: Story = {
  args: {
    ...NotLoaded.args,
    retryWaits: 'Protect is on. Turn Protect off to load the bank again.',
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Try again' }),
    ).toBeDisabled();
  },
};

/** A changed bank did not load, and the presets from before are back. */
export const EarlierBankRestored: Story = {
  args: {
    progress: sampleBank('ready', 5, 5, {
      playing: 'rig-1',
      failure: FAILED_BANK.failure,
    }),
  },
};
