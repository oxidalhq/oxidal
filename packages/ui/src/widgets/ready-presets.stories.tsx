// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { type ReadyPreset, ReadyPresets } from './ready-presets';

/**
 * Loaded presets on the chain bar: the device keeps these in memory so a
 * switch is instant, with no audio restart. The list says which one you
 * hear, which is still finishing a tail and which sleep. Presets in the
 * Gapless Bank keep their slot number and order; the rest come last.
 */
const meta: Meta = {
  id: 'widgets-loaded-presets',
  title: 'Shared/Widgets/Loaded presets',
  parameters: { layout: 'centered' },
};
export default meta;

const START: ReadyPreset[] = [
  { id: 'a', name: 'Bogner Fullstack + Octave', state: 'playing' },
  { id: 'b', name: 'Reference · Stereo effects', state: 'processing' },
  { id: 'c', name: 'Dumble Spread + Hold', state: 'sleeping' },
  {
    id: 'd',
    name: 'Matchless Crunch + Hold',
    state: 'sleeping',
    note: 'Modified',
  },
];

// Slot 2 is in the bank but not loaded; preset a is loaded outside it.
const BANK = ['c', 'not-loaded', 'd', 'b'];
const openBank = fn();

const LARGE: ReadyPreset[] = Array.from({ length: 24 }, (_, i) => ({
  id: `rig-${i + 1}`,
  name:
    i % 3
      ? `Rig ${i + 1}`
      : `Rig ${i + 1} · Matchless Crunch into a very wide stereo hall`,
  state: i === 6 ? 'playing' : i === 3 ? 'processing' : 'sleeping',
  note: i % 4 ? undefined : 'Modified',
  unavailable: i === 9,
}));

function Demo() {
  const [presets, setPresets] = useState(START);
  return (
    <ReadyPresets
      presets={presets}
      bank={BANK}
      onOpenBank={openBank}
      onSwitch={(id) =>
        setPresets((all) =>
          all.map((p) => ({
            ...p,
            state:
              p.id === id
                ? 'playing'
                : p.state === 'playing'
                  ? 'processing'
                  : p.state,
          })),
        )
      }
    />
  );
}

export const OnTheBar: StoryObj = {
  render: () => <Demo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: /4 loaded/ }));
    const list = within(
      await page.findByRole('dialog', { name: 'Loaded presets' }),
    );
    const expectOrder = async () => {
      const rows = list.getAllByRole('listitem');
      await expect(rows).toHaveLength(4);
      await expect(rows[0]).toHaveTextContent(/^Slot 1 Dumble Spread/);
      await expect(rows[1]).toHaveTextContent(/^Slot 3 Matchless Crunch/);
      await expect(rows[2]).toHaveTextContent(/^Slot 4 Reference/);
      await expect(rows[3]).toHaveTextContent(/^Bogner.*Outside bank/);
    };
    await expectOrder();
    await expect(
      list.getByRole('button', { name: /Bogner Fullstack \+ Octave/ }),
    ).toBeDisabled();
    await userEvent.click(
      list.getByRole('button', { name: /Matchless Crunch \+ Hold/ }),
    );
    await expect(
      list.getByRole('button', { name: /Matchless Crunch \+ Hold/ }),
    ).toHaveAttribute('aria-current', 'true');
    await expectOrder();
  },
};

/** A long bank scrolls; its button stays in reach while switching waits. */
export const LargeBank: StoryObj = {
  render: () => (
    <ReadyPresets
      presets={LARGE}
      bank={LARGE.map((preset) => preset.id)}
      disabled
      onSwitch={fn()}
      onOpenBank={openBank}
    />
  ),
  play: async ({ canvasElement }) => {
    openBank.mockClear();
    const page = within(canvasElement.ownerDocument.body);
    const trigger = within(canvasElement).getByRole('button', {
      name: /24 loaded/,
    });
    await userEvent.click(trigger);
    const list = within(
      await page.findByRole('dialog', { name: 'Loaded presets' }),
    );
    await expect(list.getByRole('button', { name: /Rig 2 / })).toBeDisabled();
    const scroller = list.getByRole('list');
    await expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    await expect(scroller.scrollWidth).toBe(scroller.clientWidth);
    await userEvent.click(
      list.getByRole('button', { name: 'Open Gapless Bank' }),
    );
    await expect(openBank).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(page.queryByRole('dialog', { name: 'Loaded presets' })).toBeNull(),
    );
    // Leave the list open to look at.
    await userEvent.click(trigger);
  },
};

/** Until the bank order is known, rows carry no numbers. */
export const UnknownOrder: StoryObj = {
  render: () => (
    <ReadyPresets presets={START} onSwitch={fn()} onOpenBank={openBank} />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: /4 loaded/ }),
    );
    const dialog = await page.findByRole('dialog', { name: 'Loaded presets' });
    await expect(dialog).not.toHaveTextContent(/Slot|Outside bank/);
  },
};
