// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Switch } from '@oxidal/design-system/components/switch';
import {
  BlockPanelControl,
  SelectedBlockPanel,
} from '@oxidal/design-system/widgets/selected-block-panel';

import type { EqState } from '../../web/src/generated/contract';
import { LiveEq } from '../../web/src/LiveEq';

const meta: Meta = {
  id: 'product-rig-block-eq',
  title: 'Classic/App examples/Rig block EQ',
  parameters: { layout: 'padded' },
};
export default meta;

const openingEq = {
  enabled: true,
  pre: false,
  bands: [
    { type: 'lowshelf', freqHz: 120, gainDb: 0, q: 0.707 },
    { type: 'bell', freqHz: 250, gainDb: 0, q: 1 },
    { type: 'bell', freqHz: 500, gainDb: 0, q: 1 },
    { type: 'bell', freqHz: 1000, gainDb: 0, q: 1 },
    { type: 'bell', freqHz: 2000, gainDb: 0, q: 1 },
    { type: 'highshelf', freqHz: 6000, gainDb: 0, q: 0.707 },
  ],
} satisfies EqState;

function BlockPreview({
  title,
  caption,
  position,
}: {
  title: string;
  caption: string;
  position: string;
}) {
  const blockId = 'capture';
  const [state, setState] = useState({
    session: 'rig-preview',
    revision: 0,
    eq: [{ block_id: blockId, eq: openingEq as EqState }],
  });
  const [enabled, setEnabled] = useState(true);
  const [all, setAll] = useState(false);
  const [minimised, setMinimised] = useState(false);
  const [values, setValues] = useState({
    'Input gain': 0.5,
    'Output gain': 0.5,
    Mix: 1,
  });
  return (
    <SelectedBlockPanel
      title={title}
      caption={caption}
      position={position}
      on={enabled}
      onMinimise={() => setMinimised(true)}
      minimised={minimised}
      onExpand={() => setMinimised(false)}
      renderSwitch={(id) => (
        <Switch id={id} checked={enabled} onCheckedChange={setEnabled} />
      )}
      onAllControls={() => setAll(!all)}
      controlCount={Object.keys(values).length}
      allControls={
        all ? <p>Preset settings · routing and engine</p> : undefined
      }
      visualEditor={
        <LiveEq
          state={state}
          blockId={blockId}
          disabled={false}
          onEditing={() => {}}
          onChange={setState}
          send={async (current, edit) => {
            const eq = { ...current.eq[0]!.eq };
            switch (edit.kind) {
              case 'band':
                eq.bands = [...eq.bands];
                eq.bands[edit.index] = edit.band;
                break;
              case 'enabled':
                eq.enabled = edit.value;
                break;
              case 'pre':
                eq.pre = edit.value;
                break;
              case 'reset':
                Object.assign(eq, openingEq);
                break;
            }
            return {
              ...current,
              revision: current.revision + 1,
              eq: [{ block_id: blockId, eq }],
            };
          }}
        />
      }
      controls={Object.entries(values).map(([label, value]) => (
        <BlockPanelControl
          key={label}
          caption={label}
          field={{
            label,
            value,
            min: 0,
            max: 1,
            step: 0.01,
            onChange: (next) => setValues((old) => ({ ...old, [label]: next })),
          }}
        />
      ))}
    />
  );
}

type EqStory = StoryObj<{ title: string; caption: string; position: string }>;

export const MorningGlory: EqStory = {
  name: 'All-Night Atlas · Morning Glory',
  args: {
    title: 'drive-morning-glory · JHS Morning Glory',
    caption: 'Pedal · NAM',
    position: 'Path 4 · 1 of 2',
  },
  render: (args) => <BlockPreview {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const eq = within(canvas.getByRole('region', { name: 'Block EQ' }));
    await expect(canvas.getAllByText('EQ band gains')).toHaveLength(1);
    const band = eq.getByRole('button', { name: /^EQ band 2,/ });
    band.focus();
    await userEvent.keyboard('{Enter}{ArrowUp}');
    await expect(band).toHaveAttribute('aria-pressed', 'true');
    await expect(band).toHaveAccessibleName(/0\.5 dB/);
    const settings = within(eq.getByRole('group', { name: 'Band 2 settings' }));
    await expect(
      settings.getByRole('button', { name: /^Adjust EQ Gain / }),
    ).toHaveTextContent('0.5 dB');
    await userEvent.click(eq.getByRole('button', { name: 'EQ on' }));
    await expect(eq.getByRole('button', { name: 'EQ off' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await userEvent.click(eq.getByRole('button', { name: /After model/ }));
    await expect(
      eq.getByRole('button', { name: /Before model/ }),
    ).toBeVisible();
    await userEvent.click(eq.getByRole('button', { name: 'Reset EQ' }));
    await expect(
      settings.getByRole('button', { name: /^Adjust EQ Gain / }),
    ).toHaveTextContent('0 dB');
    await userEvent.click(
      canvas.getByRole('button', { name: /^All controls/ }),
    );
    await expect(
      canvas.getAllByRole('region', { name: 'Block EQ' }),
    ).toHaveLength(1);
    const panel = canvas.getByRole('region', {
      name: /Morning Glory controls/,
    });
    await expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  },
};

export const NativeAmp: EqStory = {
  name: 'Native amp capture',
  args: {
    title: 'Bogner Fullstack',
    caption: 'Amp · NAM',
    position: 'Main line · 1 of 1',
  },
  render: (args) => <BlockPreview {...args} />,
};
