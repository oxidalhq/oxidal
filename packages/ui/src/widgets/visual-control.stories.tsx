// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import {
  blockPanelVisualClass,
  SelectedBlockPanel,
} from './selected-block-panel';
import { VisualControl } from './visual-control';

const meta: Meta = {
  id: 'widgets-control-graph',
  title: 'Shared/Widgets/Control graph',
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'The selected capture’s real parameter ranges, with matching sliders. Drag a point vertically or use arrow keys. Resize the graph using its lower handle, expand it, or hide it without resetting edits. This shows control values, not a measured NAM frequency response.',
      },
    },
  },
};
export default meta;

function Capture() {
  const [values, setValues] = useState([0.5, 0.5, 1]);
  const controls = ['Input gain', 'Output gain', 'Mix'].map((label, index) => ({
    id: String(index),
    label,
    min: 0,
    max: 1,
    step: 0.001,
    value: values[index]!,
  }));
  const change = (id: string, value: number) =>
    setValues((current) =>
      current.map((v, index) => (String(index) === id ? value : v)),
    );
  return (
    <SelectedBlockPanel
      title="NAM capture"
      caption="Full rig"
      position="Path 2 · 2 of 2"
      on
      onMinimise={() => {}}
      renderSwitch={() => <span>Block on</span>}
      onAllControls={() => {}}
      controlCount={3}
      actions={
        <Button onClick={() => setValues([0.75, 0.5, 0.8])}>
          Recall scene
        </Button>
      }
      visual={
        <VisualControl
          kind="amp"
          controls={controls}
          onControl={change}
          className={blockPanelVisualClass}
        />
      }
      controls={null}
      allControls={controls.map((control) => (
        <label key={control.id} className="grid gap-2">
          {control.label} · {control.value}
          <Slider
            label={`${control.label} value`}
            value={[control.value]}
            min={0}
            max={1}
            step={0.001}
            onValueChange={([value]) => change(control.id, value!)}
          />
        </label>
      ))}
    />
  );
}

export const CaptureControls: StoryObj = {
  render: () => <Capture />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Recall scene' }));
    await expect(
      canvas.getByRole('slider', { name: 'Input gain' }),
    ).toHaveAttribute('aria-valuenow', '0.75');
    await userEvent.click(canvas.getByRole('button', { name: 'Expand graph' }));
    await expect(
      canvas.getByRole('separator', { name: 'Graph height' }),
    ).toHaveAttribute('aria-valuenow', '400');
    await userEvent.click(canvas.getByRole('button', { name: 'Hide graph' }));
    await expect(
      canvas.getByRole('slider', { name: 'Input gain value' }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Show graph' }));
    await expect(
      canvas.getByRole('slider', { name: 'Input gain' }),
    ).toHaveAttribute('aria-valuenow', '0.75');
  },
};

/** A control whose range does not begin on a step boundary. */
export const OffsetRange: StoryObj = {
  render: function Render() {
    const [gain, setGain] = useState(0.7);
    return (
      <div className="grid h-64 gap-3 p-4">
        <VisualControl
          kind="amp"
          controls={[
            {
              id: 'gain',
              label: 'Gain',
              value: gain,
              min: 0.3,
              max: 4.3,
              step: 0.2,
            },
          ]}
          onControl={(_, value) => setGain(value)}
        />
        <p role="status">Gain {gain.toFixed(1)}</p>
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole('slider', { name: 'Gain' }).focus();
    await userEvent.keyboard('{ArrowUp}');
    await expect(canvas.getByRole('status')).toHaveTextContent('Gain 0.9');
  },
};
