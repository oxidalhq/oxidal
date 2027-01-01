// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowsLeftRight,
  Footprints,
  GridFour,
  Intersect,
  Note,
  SlidersHorizontal,
  Waveform,
} from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, waitFor, within } from 'storybook/test';

import { Button } from '@oxidal/design-system/components/button';
import { GaplessBank } from '@oxidal/design-system/patterns/gapless-bank';
import {
  ActionCard,
  ActionCards,
  ToolRow,
} from '@oxidal/design-system/widgets/action-card';

import { ScenePads } from '../../web/src/ScenePads';

const scenes = [
  'Studio Clean',
  'Funk',
  'Chime',
  'Edge',
  'Classic Rock',
  'Modern Rock',
  'Lead',
  'Big Finish',
].map((name) => ({ id: name, name }));
const rigs = [
  'Beefy Blues Stack',
  'Velvet Hollow',
  'Vocal Lead',
  'Punch Channel',
];
const none = () => {};

function Panel({
  morph,
  fading = false,
  onSelect,
}: {
  morph?: string;
  fading?: boolean;
  onSelect?: () => void;
}) {
  const [active, setActive] = useState('Classic Rock');
  const [collapsed, setCollapsed] = useState(true);
  return (
    <div className="grid min-h-dvh content-end p-3">
      <section
        aria-label="Scenes panel"
        className="mx-auto grid w-full max-w-3xl min-w-0 gap-3 rounded-xl border border-border bg-card p-3"
      >
        <ScenePads
          compact
          wrap
          scenes={scenes}
          active={active}
          fading={fading}
          disabled={false}
          onSelect={(id) => {
            setActive(id);
            onSelect?.();
          }}
          onMenu={none}
        />
        <ActionCards>
          <ActionCard
            icon={<Intersect />}
            title="Morph"
            value={morph}
            active={!!morph}
          >
            Blend smoothly from {active} into another scene
          </ActionCard>
          <ActionCard icon={<GridFour />} title="Edit scene blocks">
            Choose which blocks play in each scene
          </ActionCard>
          <ActionCard icon={<Footprints />} title="Assign a stomp switch">
            Turn several blocks on and off with one press
          </ActionCard>
        </ActionCards>
        <ToolRow label="Scene tools">
          <Button variant="secondary" size="sm">
            <SlidersHorizontal aria-hidden="true" /> Scene settings · 8
          </Button>
          <Button variant="secondary" size="sm">
            <ArrowsLeftRight aria-hidden="true" /> Compare scenes
          </Button>
          <Button variant="secondary" size="sm">
            <Note aria-hidden="true" /> Scene note
          </Button>
          <Button variant="secondary" size="sm">
            <Waveform aria-hidden="true" /> Scene change · tails ring out
          </Button>
        </ToolRow>
        <GaplessBank
          entries={rigs.map((name, i) => ({
            id: name,
            name,
            state: 'ready',
            binding: `01·${'ABCD'[i]}`,
          }))}
          onRecall={none}
          collapsed={collapsed}
          onCollapsedChange={setCollapsed}
        />
      </section>
    </div>
  );
}

const meta = {
  title: 'Focus/Rig/Scenes panel',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;

/** Scenes first, then what you can do with them, then other rigs. */
export const Scenes: StoryObj = {
  render: () => <Panel />,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const last = canvas.getByRole('button', { name: 'Scene 8: Big Finish' });
    // Every scene is on screen without scrolling sideways.
    await expect(last.getBoundingClientRect().right).toBeLessThanOrEqual(
      window.innerWidth,
    );
    await userEvent.click(last);
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await expect(
      canvas.getByRole('button', { name: /^Morph/ }),
    ).toHaveTextContent('from Big Finish');
  },
};

export const Morphing: StoryObj = { render: () => <Panel morph="67%" /> };

function Changing() {
  const [fading, setFading] = useState(false);
  return (
    <Panel
      fading={fading}
      onSelect={() => {
        setFading(true);
        setTimeout(() => setFading(false), 900);
      }}
    />
  );
}

/** The tabs keep their place and size while a scene change fades in. */
export const Fading: StoryObj = {
  render: () => <Changing />,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const tabs = canvas.getByRole('group', { name: 'Scenes' });
    const boxes = () =>
      within(tabs)
        .getAllByRole('button', { name: /^Scene \d/ })
        .map((tab) => {
          const { x, y, width, height } = tab.getBoundingClientRect();
          return [x, y, width, height].map(Math.round);
        });
    const before = boxes();
    await userEvent.click(canvas.getByRole('button', { name: /^Scene 2/ }));
    await expect(tabs).toHaveAttribute('aria-busy', 'true');
    await expect(boxes()).toEqual(before);
    await waitFor(() => expect(tabs).toHaveAttribute('aria-busy', 'false'));
    await expect(boxes()).toEqual(before);
  },
};
