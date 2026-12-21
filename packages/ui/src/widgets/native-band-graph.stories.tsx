// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { BlockOutputLevels, IrStereo } from './ir-facts';
import { NativeBandGraph } from './native-band-graph';
import { SelectedBlockPanel } from './selected-block-panel';

const meta: Meta = {
  id: 'widgets-native-block-eq-and-ir',
  title: 'Shared/Widgets/Native block EQ and IR',
};
export default meta;
function Editor() {
  const [bands, setBands] = useState(
    [80, 160, 500, 1500, 3500, 8000].map((freqHz) => ({
      type: 'bell',
      freqHz,
      gainDb: 0,
      q: 1,
    })),
  );
  const [stereo, setStereo] = useState(true);
  return (
    <div className="max-w-xl space-y-3">
      <NativeBandGraph
        enabled
        bands={bands}
        onBand={(index, band) =>
          setBands((list) => list.map((v, i) => (i === index ? band : v)))
        }
      />
      <BlockOutputLevels levels={stereo ? [-12, -18] : [-15, -15]} />
      <IrStereo image={stereo ? 'stereo' : 'mono-user'} onChange={setStereo} />
    </div>
  );
}
export const Cabinet: StoryObj = {
  render: () => <Editor />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const band = canvas.getByRole('button', { name: /^EQ band 2,/ });
    band.focus();
    await userEvent.keyboard('{ArrowUp}');
    await expect(band).toHaveAccessibleName(/0\.5 dB/);
    const stereo = canvas.getByRole('switch', { name: 'Stereo IR' });
    await userEvent.click(stereo);
    await expect(stereo).not.toBeChecked();
    await expect(canvas.getByText('R -15.0 dBFS')).toBeVisible();
  },
};

export const FocusDock: StoryObj = {
  render: () => (
    <div className="grid min-w-0 gap-4">
      {[440, 900].map((width) => (
        <div
          key={width}
          className="focus-native-editor max-w-full"
          style={{ width }}
        >
          <SelectedBlockPanel
            title={width === 440 ? 'Studio 2×12' : 'Studio 4×12'}
            caption="Full rig (amp + cab)"
            position="Main line · 2 of 2"
            on
            onMinimise={() => {}}
            onAllControls={() => {}}
            controlCount={4}
            renderSwitch={(id) => (
              <input id={id} type="checkbox" defaultChecked />
            )}
            visualEditor={<Editor />}
            controls={['Input gain', 'Output gain', 'Mix'].map((label) => (
              <span key={label}>{label}</span>
            ))}
          />
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const panel of canvasElement.querySelectorAll<HTMLElement>(
      '.focus-native-editor',
    )) {
      await expect(panel.scrollWidth).toBeLessThanOrEqual(
        panel.clientWidth + 1,
      );
      const graph = panel.querySelector<HTMLElement>(
        '[data-slot="native-eq-graph"]',
      )!;
      await expect(graph.clientWidth).toBeGreaterThanOrEqual(
        Math.min(320, panel.clientWidth - 50),
      );
      const labels = [...graph.querySelectorAll('button > span')].map((el) =>
        el.getBoundingClientRect(),
      );
      await expect(labels).toHaveLength(6);
      for (let i = 1; i < labels.length; i++) {
        await expect(labels[i]!.left).toBeGreaterThanOrEqual(
          labels[i - 1]!.right,
        );
      }
      const band = within(panel).getByRole('button', { name: /^EQ band 2,/ });
      band.focus();
      await userEvent.keyboard('{ArrowUp}');
      await expect(band).toHaveAccessibleName(/0\.5 dB/);
    }
  },
};
