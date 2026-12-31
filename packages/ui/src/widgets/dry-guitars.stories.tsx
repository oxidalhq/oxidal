// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { MusicNote, Pause, Play } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import { type DryGuitar, DryGuitars } from './dry-guitars';

/**
 * Beside Play in the Rig's toolbar, and in the Player on smaller screens.
 * Selecting a recording plays it through the current preset.
 */
const meta: Meta = {
  id: 'widgets-dry-guitars',
  title: 'Shared/Widgets/Dry guitars',
  parameters: { layout: 'centered' },
};
export default meta;

const GUITARS: DryGuitar[] = [
  { id: 'a', name: 'Clean arpeggio, neck pickup', length: '0:18' },
  { id: 'b', name: 'Palm mutes in drop D', length: '0:12' },
  { id: 'c', name: 'Slow lead with bends', length: '0:24' },
  {
    id: 'd',
    name: 'DI 2026-11-23 08:43 · second take with the volume rolled back',
    length: '1:07',
  },
  ...Array.from({ length: 12 }, (_, i) => ({
    id: `take-${i + 1}`,
    name: `Take ${i + 1}`,
    length: '0:15',
  })),
];
const openAll = fn();

function Demo({ start }: { start?: string }) {
  const [chosen, setChosen] = useState(start);
  const [playing, setPlaying] = useState(!!start);
  const [repeat, setRepeat] = useState(true);
  return (
    <DryGuitars
      guitars={GUITARS}
      chosen={chosen}
      playing={playing}
      repeat={repeat}
      onPlay={(id) => {
        setChosen(id);
        setPlaying(true);
      }}
      onStop={() => setPlaying(false)}
      onRepeat={setRepeat}
      onOpenAll={openAll}
    />
  );
}

export const PlayThroughPreset: StoryObj = {
  render: () => <Demo />,
  play: async ({ canvasElement }) => {
    openAll.mockClear();
    const page = within(canvasElement.ownerDocument.body);
    const trigger = within(canvasElement).getByRole('button', {
      name: 'Dry guitar',
    });
    await userEvent.click(trigger);
    const list = within(
      await page.findByRole('dialog', { name: 'Dry guitars' }),
    );
    await userEvent.click(
      list.getByRole('button', { name: /^Play Palm mutes in drop D/ }),
    );
    // It stays open, so the next one is one press away.
    const stop = list.getByRole('button', {
      name: /^Stop Palm mutes in drop D/,
    });
    await expect(stop).toHaveAttribute('aria-current', 'true');
    await expect(stop).toHaveTextContent('Playing');
    await userEvent.click(stop);
    await userEvent.click(
      list.getByRole('button', { name: /^Play Slow lead with bends/ }),
    );
    await userEvent.click(list.getByRole('switch', { name: 'Repeat' }));
    await expect(
      list.getByRole('switch', { name: 'Repeat' }),
    ).not.toBeChecked();
    await userEvent.click(
      list.getByRole('button', { name: 'Open DI and reamps' }),
    );
    await expect(openAll).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(page.queryByRole('dialog', { name: 'Dry guitars' })).toBeNull(),
    );
    // Leave the list open to look at.
    await userEvent.click(trigger);
  },
};

/**
 * The Rig's toolbar with a song playing: Play belongs to the song, and the dry
 * guitar has its own button. Either one stops without touching the other.
 */
export const BesideASong: StoryObj = {
  render: function Song() {
    const [song, setSong] = useState(true);
    return (
      <div className="flex items-center rounded-xl border border-border bg-card">
        <Button
          variant="ghost"
          size="icon"
          aria-label={song ? 'Pause backing' : 'Play backing'}
          onClick={() => setSong(!song)}
        >
          {song ? <Pause weight="fill" /> : <Play weight="fill" />}
        </Button>
        <Button variant="ghost" title="Player and stems">
          <MusicNote aria-hidden="true" />
          <span className="tabular-nums">1:07</span>
        </Button>
        <Demo start="b" />
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole('button', { name: 'Dry guitar On' });
    await userEvent.click(trigger);
    const list = within(
      await page.findByRole('dialog', { name: 'Dry guitars' }),
    );
    await userEvent.click(
      list.getByRole('button', { name: /^Stop Palm mutes in drop D/ }),
    );
    await expect(trigger).toHaveAccessibleName('Dry guitar');
    await userEvent.keyboard('{Escape}');
    await expect(
      await canvas.findByRole('button', { name: 'Pause backing' }),
    ).toBeVisible();
    await userEvent.click(trigger);
    await userEvent.click(
      within(
        await page.findByRole('dialog', { name: 'Dry guitars' }),
      ).getByRole('button', { name: /^Play Palm mutes in drop D/ }),
    );
  },
};

/** With no sound running, the list says so instead of doing nothing. */
export const AudioStopped: StoryObj = {
  render: () => (
    <DryGuitars
      guitars={GUITARS}
      repeat={false}
      waits="Start the audio to play one."
      onPlay={fn()}
      onStop={fn()}
      onRepeat={fn()}
      onOpenAll={openAll}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Dry guitar' }),
    );
    const list = within(
      await page.findByRole('dialog', { name: 'Dry guitars' }),
    );
    await expect(list.getByRole('status')).toHaveTextContent('Start the audio');
    await expect(
      list.getByRole('button', { name: /^Play Palm mutes in drop D/ }),
    ).toBeDisabled();
  },
};
