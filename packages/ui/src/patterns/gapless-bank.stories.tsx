// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { GaplessBank, type GaplessEntry } from './gapless-bank';

export default {
  id: 'patterns-gapless-bank',
  title: 'Focus/Stage/Gapless Bank',
  parameters: { layout: 'padded' },
} satisfies Meta;

const entries: GaplessEntry[] = [
  {
    id: 'beefy',
    name: 'Beefy Blues Stack Dual',
    scene: 'Lead',
    binding: 'A',
    state: 'ready',
  },
  {
    id: 'blue',
    name: 'Blue Hammer',
    scene: 'Blues',
    binding: 'B',
    state: 'playing',
  },
  { id: 'glass', name: 'Glass', scene: 'Clean', binding: 'C', state: 'ready' },
  { id: 'metal', name: 'Heavy Cabinet Lab', binding: 'D', state: 'ready' },
];
function LiveBank({ rows }: { rows: GaplessEntry[] }) {
  const [playing, setPlaying] = useState('blue');
  const [automatic, setAutomatic] = useState(false);
  return (
    <GaplessBank
      entries={rows.map((row) =>
        row.state === 'ready' || row.state === 'playing'
          ? { ...row, state: row.id === playing ? 'playing' : 'ready' }
          : row,
      )}
      nextSong="Slow Blues"
      controllers={[
        {
          label: automatic
            ? 'Chocolate 1 · Ch 1 · 01 · Rigs'
            : 'Chocolate 1 · Ch 1 · 01 · Scenes',
          scenes: automatic
            ? []
            : ['A · Clean', 'B · Blues', 'C · Brutal', 'D · Lead'],
          mode: {
            name: 'Chocolate 1',
            chocolate: true,
            automatic,
            onChange: setAutomatic,
          },
        },
      ]}
      onRecall={setPlaying}
    />
  );
}

export const FourRigs: StoryObj = {
  render: () => <LiveBank rows={entries} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const assignments = canvas.getByRole('group', {
      name: 'Controller scene assignments',
    });
    const labels = Array.from(assignments.children);
    await expect(labels).toHaveLength(4);
    const tops = labels.map((label) => label.getBoundingClientRect().top);
    await expect(tops[0]).toBe(tops[1]);
    await expect(tops[2]).toBe(tops[3]);
    await expect(assignments.scrollWidth).toBeLessThanOrEqual(
      assignments.clientWidth,
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /A Beefy Blues Stack Dual/ }),
    );
    await expect(
      canvas.getByRole('button', {
        name: /A Beefy Blues Stack Dual Lead Playing/,
      }),
    ).toBeDisabled();
    await expect(
      canvas.getByRole('button', { name: /B Blue Hammer Blues Ready/ }),
    ).toBeEnabled();
    await userEvent.click(canvas.getByRole('button', { name: /Gapless Bank/ }));
    await expect(canvas.queryByText('Blue Hammer')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: /Gapless Bank/ }));
  },
};

export const Preparing: StoryObj = {
  render: () => (
    <LiveBank
      rows={[
        ...entries,
        { id: 'haze', name: 'Swell', state: 'preparing' },
        {
          id: 'dawn',
          name: 'Ambient swells with a spacious dual amplifier clean sound',
          state: 'waiting',
          reason: 'Waiting for memory',
        },
        {
          id: 'dry',
          name: 'Acoustic',
          state: 'failed',
          reason: 'Missing cabinet model',
        },
        { id: 'organ', name: 'Octaves', scene: 'Church', state: 'ready' },
        { id: 'lab', name: 'Rehearsal', state: 'ready' },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Next bank page' }),
    );
    await expect(
      canvas.getByRole('button', { name: /Waiting for memory/ }),
    ).toBeDisabled();
    await expect(
      canvas.getByRole('button', { name: /Missing cabinet model/ }),
    ).toBeDisabled();
    await expect(
      canvas.getByRole('button', { name: /Swell Preparing/ }),
    ).toBeDisabled();
    const search = canvas.getByRole('searchbox');
    await userEvent.type(search, 'Church');
    await expect(
      canvas.getByRole('button', { name: /Octaves Church/ }),
    ).toBeVisible();
    await userEvent.clear(search);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Next bank page' }),
    );
  },
};

export const NoScenes: StoryObj = {
  render: () => (
    <GaplessBank
      entries={[
        entries[0]!,
        {
          id: 'mesa',
          binding: 'B',
          name: 'Mesa Pitch Shift',
          state: 'playing',
        },
        {
          id: 'verb',
          binding: 'C',
          name: 'Stereo Crunch Verb',
          state: 'ready',
        },
        { ...entries[1]!, binding: undefined, state: 'ready' },
      ]}
      controllers={[
        {
          label: 'Chocolate 1 · Ch 1 · 01 · Scenes',
          scenes: [],
          hint: 'This rig has no scenes. Press C+D for 02, then A–D for a rig.',
        },
      ]}
      setup="Removed from bank · D. Reassign in Gapless Bank programs."
      onRecall={() => {}}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/This rig has no scenes/)).toBeVisible();
    await expect(
      canvas.queryByRole('group', { name: 'Controller scene assignments' }),
    ).toBeNull();
    await expect(
      canvas.getByRole('link', { name: 'MIDI settings' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: /C Stereo Crunch Verb Ready/ }),
    ).toBeEnabled();
  },
};

export const Empty: StoryObj = {
  render: () => <LiveBank rows={[]} />,
};

function ControllerPair() {
  const [chocolate, setChocolate] = useState(false);
  const [captain, setCaptain] = useState(true);
  return (
    <GaplessBank
      entries={entries.map((entry, i) => ({
        ...entry,
        binding: `1·${entry.binding} 2·P${i + 5}`,
      }))}
      controllers={[
        {
          label: chocolate
            ? 'Input 1 · Chocolate 1 · Ch 1 · 01 · Rigs'
            : 'Input 1 · Chocolate 1 · Ch 1 · 02 · Rigs',
          scenes: [],
          hint: chocolate
            ? 'Choose a rig to use A–D for scenes'
            : 'A+B for scenes',
          mode: {
            name: 'Chocolate 1',
            chocolate: true,
            automatic: chocolate,
            onChange: setChocolate,
          },
        },
        {
          label: 'Input 2 · MIDI Captain · Ch 1 · P6',
          scenes: [],
          hint: 'Scenes P1–P4 · Rigs P5–P10',
          mode: {
            name: 'MIDI Captain',
            automatic: captain,
            onChange: setCaptain,
          },
        },
      ]}
      onRecall={() => {}}
    />
  );
}

export const TwoInputs: StoryObj = {
  render: () => <ControllerPair />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: /1·B 2·P6 Blue Hammer/ }),
    ).toBeDisabled();
    await expect(canvas.getByText(/Input 2 · MIDI Captain/)).toBeVisible();
    const first = within(
      canvas.getByRole('radiogroup', { name: 'Scene mode for Chocolate 1' }),
    );
    const second = within(
      canvas.getByRole('radiogroup', { name: 'Scene mode for MIDI Captain' }),
    );
    await expect(first.getByRole('radio', { name: 'Manual' })).toBeChecked();
    await expect(
      second.getByRole('radio', { name: 'Auto Scene' }),
    ).toBeChecked();
    await userEvent.click(first.getByRole('radio', { name: 'Auto Scene' }));
    await userEvent.click(second.getByRole('radio', { name: 'Manual' }));
    await expect(
      first.getByRole('radio', { name: 'Auto Scene' }),
    ).toBeChecked();
    await expect(second.getByRole('radio', { name: 'Manual' })).toBeChecked();
    const help = canvas.getByRole('button', {
      name: 'About Auto Scene for MIDI Captain',
    });
    await userEvent.click(help);
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole('dialog', {
      name: 'Auto Scene for MIDI Captain',
    });
    await expect(dialog).toHaveTextContent(
      /Press the same switch again to return to rigs/,
    );
    await expect(dialog).not.toHaveTextContent(/Changing pages/);
    await userEvent.keyboard('{Escape}');
    await expect(page.queryByRole('dialog')).toBeNull();
    await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(
      canvasElement.clientWidth,
    );
  },
};
