// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Card } from '../components/ui/card';
import { plugins } from '../focus/plugin-model';
import { pitchControls } from '../lib/plugin';
import { MOMENT_CONTROLS, MOMENT_PLUGIN } from './moment.fixture';
import {
  type PluginControl,
  PluginPanel,
  PluginSlider,
  type PluginView,
} from './plugin-panel';
import {
  BARE_CONTROLS,
  BARE_PLUGIN,
  CONTROLS,
  PLUGIN,
} from './plugin-panel.data';

/**
 * How any LV2 plugin is presented: picture, name, maker and purpose at the
 * top, the controls that matter most as large fields, the rest in the
 * plugin's own groups. The second story is the same plugin with only what
 * the device reports today.
 */
const meta: Meta = {
  id: 'patterns-lv2-plugin-panel',
  title: 'Classic/Rig/LV2 plugin panel',
  parameters: { layout: 'padded' },
};
export default meta;

function Demo({
  plugin,
  initial,
}: {
  plugin: PluginView;
  initial: PluginControl[];
}) {
  const [controls, setControls] = useState(initial);
  const [on, setOn] = useState(true);
  return (
    <Card className="mx-auto max-w-2xl">
      <PluginPanel
        plugin={plugin}
        controls={controls}
        on={on}
        onToggle={setOn}
        onControl={(symbol, value) =>
          setControls((all) =>
            all.map((c) => (c.symbol === symbol ? { ...c, value } : c)),
          )
        }
        onRestoreDefaults={() =>
          setControls((all) =>
            all.map((c) =>
              c.hidden || c.default === undefined
                ? c
                : { ...c, value: c.default },
            ),
          )
        }
      />
    </Card>
  );
}

export const Described: StoryObj = {
  name: 'A plugin that describes itself well',
  render: () => <Demo plugin={PLUGIN} initial={CONTROLS} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tempo = canvas.getByRole('switch', { name: 'Follow the tempo' });
    const restore = canvas.getByRole('button', {
      name: 'Restore factory defaults',
    });
    await expect(restore).toBeDisabled();
    await userEvent.click(tempo);
    await userEvent.click(canvas.getByRole('button', { name: /^Output/ }));
    const trails = canvas.getByRole('switch', { name: 'Trails when off' });
    await userEvent.click(trails);
    await expect(
      canvas.getByText(/2 differ from factory defaults/),
    ).toBeVisible();
    await userEvent.click(restore);
    await expect(tempo).not.toBeChecked();
    await expect(trails).toBeChecked();
    await expect(canvas.getByText(/all at factory defaults/)).toBeVisible();
    await expect(restore).toBeDisabled();
  },
};

/** Symbols and ranges only: every control still shows, labelled from its symbol. */
export const Bare: StoryObj = {
  name: 'With only what the device reports today',
  render: () => <Demo plugin={BARE_PLUGIN} initial={BARE_CONTROLS} />,
};

export const Moment: StoryObj = {
  name: 'Moment · real plugin controls',
  render: () => <Demo plugin={MOMENT_PLUGIN} initial={MOMENT_CONTROLS} />,
};

function PitchPanel() {
  const [raw, setRaw] = useState<PluginControl[]>([
    { symbol: 'enabled', kind: 'toggle', min: 0, max: 1, value: 1 },
    {
      symbol: 'semitones',
      kind: 'range',
      min: -24,
      max: 24,
      unit: 'semi',
      value: -1.632,
      default: 0,
    },
    { symbol: 'step', kind: 'toggle', min: 0, max: 1, value: 1 },
    {
      symbol: 'tonality',
      name: 'Tonality (top = off)',
      kind: 'range',
      min: 1000,
      max: 20000,
      unit: 'Hz',
      value: 20000,
    },
    {
      symbol: 'window',
      name: 'Buffer',
      kind: 'choice',
      min: 0,
      max: 4,
      value: 4,
      default: 1,
      choices: ['20 ms', '30 ms', '40 ms', '60 ms', 'Smooth chords'].map(
        (label, value) => ({ label, value }),
      ),
    },
    {
      symbol: 'keep_tone',
      name: 'Keep tone',
      kind: 'range',
      min: 0,
      max: 1,
      value: 0.5,
      default: 0,
    },
    {
      symbol: 'glide',
      name: 'Glide',
      kind: 'range',
      min: 0,
      max: 2000,
      unit: 'ms',
      value: 250,
      default: 0,
    },
  ]);
  function change(symbol: string, value: number) {
    setRaw((items) =>
      items.map((c) => (c.symbol === symbol ? { ...c, value } : c)),
    );
  }
  return (
    <div className="max-w-[362px]">
      <PluginPanel
        plugin={{ name: 'Oxidal Pitch (Stereo)' }}
        on
        controls={pitchControls('urn:oxidal:plugin:pitch#stereo', raw)}
        onControl={change}
        mainCount={7}
        renderRange={(c) => (
          <PluginSlider control={c} onChange={(v) => change(c.symbol, v)} />
        )}
      />
    </div>
  );
}

export const Pitch: StoryObj = {
  render: () => <PitchPanel />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const slider = canvas.getByRole('slider', { name: 'Semitones' });
    await expect(slider).toHaveAttribute('aria-valuenow', '-2');
    const name = canvas.getByText('Semitones');
    const value = canvas.getByText('-2 semi');
    await expect(name.getBoundingClientRect().right).toBeLessThan(
      value.getBoundingClientRect().left,
    );
    await expect(
      canvas.getByText('Tonality (top = off)').getBoundingClientRect().right,
    ).toBeLessThan(canvas.getByText('20000 Hz').getBoundingClientRect().left);
    slider.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(slider).toHaveAttribute('aria-valuenow', '-1');
    await userEvent.click(canvas.getByRole('switch', { name: 'Step' }));
    slider.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(slider).toHaveAttribute('aria-valuenow', '-0.99');
    const glide = canvas.getByRole('slider', { name: 'Glide' });
    glide.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(glide).toHaveAttribute('aria-valuenow', '260');
    await expect(canvas.getByText('Smooth chords')).toBeVisible();
  },
};

const fuzz = plugins.find((p) => p.uri === 'urn:oxidal:plugin:fuzz#stereo')!;
const wah = plugins.find((p) => p.uri === 'urn:oxidal:plugin:wah#stereo')!;

/** Voice comes first; Bias only shapes the Full voice. */
export const Fuzz: StoryObj = {
  name: 'Fuzz · two voices',
  render: () => (
    <Demo
      plugin={{
        name: 'Oxidal Fuzz (Stereo)',
        category: 'Distortion',
        description:
          'A fuzz with a clean blend, and a Full voice whose Bias makes notes sputter.',
      }}
      initial={fuzz.ports.map((port) => ({
        ...port,
        value: port.symbol === 'voice' ? 1 : (port.default ?? 0),
      }))}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('radio', { name: 'Full' })).toBeChecked();
    await expect(canvas.getByText('Bias')).toBeVisible();
  },
};

/** Movement and Voice come first; what Touch and Sweep need is folded below. */
export const Wah: StoryObj = {
  name: 'Wah · moves by itself',
  render: () => (
    <Demo
      plugin={{
        name: 'Oxidal Wah (Stereo)',
        category: 'Filter',
        description:
          'A wah that opens with your picking, rocks in time or stays where you put it.',
      }}
      initial={wah.ports.map((port) => ({ ...port, value: port.default ?? 0 }))}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const pedal = canvas.getByRole('radio', { name: 'Pedal' });
    const touch = canvas.getByRole('radio', { name: 'Touch' });
    await expect(pedal).toBeChecked();
    await userEvent.click(touch);
    await expect(touch).toBeChecked();
    await userEvent.click(canvas.getByRole('radio', { name: 'Vocal' }));
    await expect(
      canvas.getByText(/2 differ from factory defaults/),
    ).toBeVisible();
    await expect(canvas.getByText('Depth')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: /^Touch 3/ }));
    await expect(canvas.getByText('Sensitivity')).toBeVisible();
    await expect(canvas.queryByText('Division')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: /^Sweep 4/ }));
    await expect(canvas.getByText('Sync to tempo')).toBeVisible();
  },
};
