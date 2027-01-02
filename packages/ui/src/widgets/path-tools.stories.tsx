// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ComponentProps, useState } from 'react';
import { expect, fn, within } from 'storybook/test';

import { PathRow, type PathSetting } from './path-row';
import { PathTools } from './path-tools';

const PATHS: PathSetting[] = [
  { level: 0, pan: 0, invert: false },
  { level: -3, pan: 0, invert: false },
];

/** The tools where they are used: below the levels of the paths. */
function Mix({
  paths = PATHS,
  ...tools
}: ComponentProps<typeof PathTools> & { paths?: PathSetting[] }) {
  const [rows, setRows] = useState(paths);
  return (
    <div className="mx-auto grid max-w-sm gap-2 p-4">
      <div className="grid min-w-0 gap-1" role="group" aria-label="Path mix">
        {rows.map((value, i) => (
          <PathRow
            key={i}
            path={i + 1}
            value={value}
            selected={i === 0}
            disabled={tools.disabled || !!tools.working}
            onCommit={(next) =>
              setRows((all) => all.map((row, at) => (at === i ? next : row)))
            }
          />
        ))}
      </div>
      <PathTools {...tools} />
    </div>
  );
}

const meta = {
  title: 'Widgets/Path tools',
  component: Mix,
  args: { onRun: fn() },
} satisfies Meta<typeof Mix>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvasElement, args, userEvent }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole('button', { name: 'Align paths' }));
    await expect(args.onRun).toHaveBeenLastCalledWith('align');
    await userEvent.click(c.getByRole('button', { name: 'Match paths' }));
    await expect(args.onRun).toHaveBeenLastCalledWith('match');
  },
};

/** It listens in the background. The sound carries on. */
export const Listening: Story = {
  args: { working: 'align' },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.getByRole('button', { name: 'Listening…' })).toBeDisabled();
    await expect(c.getByRole('button', { name: 'Match paths' })).toBeDisabled();
    await expect(c.getByRole('status')).toHaveTextContent('test riff');
  },
};

/** Two captures of one amp that cancelled each other. */
export const Aligned: Story = {
  args: {
    paths: [PATHS[0]!, { ...PATHS[1]!, invert: true }],
    note: 'Flipped path 2. The paths line up now.',
    held: 'Path 1 waits 0.15 ms',
    onUndo: fn(),
    onClearDelay: fn(),
  },
  play: async ({ canvasElement, args, userEvent }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole('button', { name: 'Undo' }));
    await expect(args.onUndo).toHaveBeenCalledOnce();
    await userEvent.click(c.getByRole('button', { name: 'Remove delay' }));
    await expect(args.onClearDelay).toHaveBeenCalledOnce();
  },
};

export const Matched: Story = {
  args: {
    paths: [{ ...PATHS[0]!, level: -4.5 }, PATHS[1]!],
    note: 'Turned path 1 down 4.5 dB. The paths are equally loud.',
    onUndo: fn(),
  },
};

export const NothingToChange: Story = {
  args: { note: 'These paths already line up.' },
};

/** A clean amp and a fuzz share too little to line up. */
export const TooDifferent: Story = {
  args: {
    note: 'Path 2 sounds too different from path 1 to line up. Nothing changed.',
  },
};

export const OnePathPlays: Story = {
  args: {
    note: 'Only one path plays here. Choose a scene that plays both.',
  },
};

export const Failed: Story = {
  args: { note: 'Could not listen to these paths. Try again.' },
};

/** Protect holds every change. */
export const Protected: Story = { args: { disabled: true } };

export const Phone: Story = {
  args: Aligned.args,
  globals: { viewport: { value: 'mobile1' } },
};
