// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, within } from 'storybook/test';

import { SceneGrid } from '../../web/src/features/rig/SceneGrid';
import type { RigViewProps } from '../../web/src/features/rig/useMixedRigSession';
import { GearIcon } from '../../web/src/GearIcon';

const amps = [
  ['jc-clean', 'Roland JC 120B Jazz Chorus'],
  ['two-rock-clean', 'Two-Rock SSS - Ultimate Clean'],
  ['ac30-chime', 'Vox AC30 Top Boost'],
  ['super-reverb', 'Fender Super Reverb 1965'],
  ['bluesbreaker', 'Marshall Bluesbreaker 1962'],
  ['jcm800-crunch', 'Marshall JCM800 2203'],
  ['friedman-lead', 'Friedman BE-100 Deluxe'],
  ['dumble-lead', 'Dumble Overdrive Special'],
] as const;
const effects = ['Oxidal Bloom', 'Oxidal Echo', 'Oxidal Motion'];
const names = ['Clean', 'Chime', 'Edge', 'Crunch', 'Rhythm', 'Lead', 'Ambient'];

function Sheet() {
  const [updates, setUpdates] = useState<unknown>(null);
  const captures = amps.map(([node]) => ({ node, block: 'amp', value: false }));
  const props = {
    rig: {
      matching: {
        manifest: {
          extensions: {},
          tone3000: { instances: [] },
          oxidal: {
            lv2: [],
            graph: {
              nodes: [
                ...amps.map(([id]) => ({ id, kind: 'tone3000' })),
                ...effects.map((id) => ({ id, kind: 'lv2' })),
              ],
              edges: [],
            },
          },
        },
      },
      sceneSharing: { conflict: false },
      sceneUpdates: updates,
      setSceneUpdates: setUpdates,
      recallScene: () => {},
      saveScenes: () => {},
    },
    vm: {
      disabled: false,
      describeNode: (n: { id: string; kind: string }) => {
        const amp = n.kind === 'tone3000';
        return {
          block: {
            label: n.id,
            caption: amp ? 'TONE3000 · Amp' : undefined,
            face: <GearIcon gear={amp ? 'amp' : ''} name={n.id} />,
          },
        };
      },
      state: {
        control: {
          session: 's',
          scene: 'Clean',
          native_bypass_defaults: captures,
          native_bypass_armed: captures,
          scenes: {
            branches: [],
            scenes: names.map((name, i) => ({
              id: name,
              name,
              gains: [],
              bypass: amps.map(([node], j) => ({ node, value: j !== i })),
            })),
          },
          controls: amps.map(([node, name]) => ({
            target: { kind: 'native', node, parameter: 'block:amp:enabled' },
            label: `${name} · ${name} · left · enabled`,
          })),
        },
      },
    },
  } as unknown as RigViewProps;
  return <SceneGrid {...props} open onOpenChange={() => {}} />;
}

const meta = {
  title: 'Focus/Rig/Edit scenes',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;

/** The scene names and block names stay in view while the rest scrolls. */
export const ManyBlocks: StoryObj = {
  render: () => <Sheet />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const table = await page.findByRole('table');
    const scroller = table.parentElement!;
    scroller.scrollTo(200, 300);
    await new Promise(requestAnimationFrame);
    const frame = scroller.getBoundingClientRect();
    const scene = within(table).getByRole('button', { name: 'Edge' });
    await expect(scene.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      frame.top,
    );
    const block = within(table).getByRole('rowheader', {
      name: /super-reverb/,
    });
    await expect(
      Math.abs(block.getBoundingClientRect().left - frame.left),
    ).toBeLessThan(3);
    scroller.scrollTo(0, 0);
  },
};
