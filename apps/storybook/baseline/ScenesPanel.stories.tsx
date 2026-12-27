// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  DotsThree,
  Footprints,
  GridFour,
  Intersect,
} from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, within } from 'storybook/test';

import { Button } from '@oxidal/design-system/components/button';
import { GaplessBank } from '@oxidal/design-system/patterns/gapless-bank';
import {
  ActionCard,
  ActionCards,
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

function Panel({ morph }: { morph?: string }) {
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
          fading={false}
          disabled={false}
          onSelect={setActive}
          onMenu={none}
          extra={
            <Button variant="ghost" size="icon-sm" aria-label="Scene options">
              <DotsThree weight="bold" aria-hidden="true" />
            </Button>
          }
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
