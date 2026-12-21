// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, spyOn, userEvent, within } from 'storybook/test';

import { Button } from '@oxidal/design-system/components/button';

import { RigChainSurfaceChooser } from '../../web/src/features/rig/RigChainSurfaceChooser';
import type { RigViewProps } from '../../web/src/features/rig/useMixedRigSession';
import catalog from '../../web/src/fixtures/factory-lv2.json';
import { SlotChooser } from '../../web/src/SlotChooser';

/** The actual native Rig chooser, shown with a free model position. */
const meta: Meta = {
  id: 'product-rig-insertion-chooser',
  title: 'Classic/App examples/Rig insertion chooser',
  parameters: { layout: 'padded' },
};
export default meta;

function NativeChooser({
  choosePosition = false,
  modified = false,
}: {
  choosePosition?: boolean;
  modified?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState('Nothing selected');
  return (
    <div className="grid gap-3">
      <Button onClick={() => setOpen(true)}>Add at this position</Button>
      <p role="status">{choice}</p>
      {open && (
        <SlotChooser
          sampleRate={48000}
          presetName="Bogner Fullstack"
          modified={modified}
          allowEffects
          choosePosition={choosePosition}
          newPreset
          onCancel={() => setOpen(false)}
          onModel={(format) => {
            setChoice(`Selected ${format.toUpperCase()}`);
            setOpen(false);
          }}
          onEffect={(effect) => {
            setChoice(`Added ${effect.name}`);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

export const NativeInsertion: StoryObj = {
  name: 'Native chain insertion',
  render: () => <NativeChooser />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add at this position' }),
    );
    await expect(
      page.getByRole('button', { name: /Add NAM|Amp, pedal or rig capture/ }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('status', { hidden: true }),
    ).toHaveTextContent('Nothing selected');
    await userEvent.keyboard('{Escape}');
    await expect(await canvas.findByRole('status')).toHaveTextContent(
      'Nothing selected',
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add at this position' }),
    );
    await userEvent.click(
      page.getByRole('button', { name: /Add NAM|Amp, pedal or rig capture/ }),
    );
    await expect(await canvas.findByRole('status')).toHaveTextContent(
      'Selected NAM',
    );
  },
};

export const ChoosePosition: StoryObj = {
  name: 'Choose a native position',
  render: () => <NativeChooser choosePosition />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add at this position' }),
    );
    await expect(
      page.getByText('Choose a position and a NAM model.'),
    ).toBeVisible();
  },
};

export const EditedNativePreset: StoryObj = {
  name: 'Add an effect to edited TONE3000',
  render: () => <NativeChooser modified />,
  beforeEach: () => {
    const fetch = window.fetch.bind(window);
    const mock = spyOn(window, 'fetch').mockImplementation((input, init) => {
      if (typeof input === 'string' && input.startsWith('/api/v1/plugins/lv2?'))
        return Promise.resolve(
          Response.json({
            sample_rate: 48000,
            plugins: catalog.filter(
              (plugin) => plugin.uri === 'urn:oxidal:plugin:echo#stereo',
            ),
          }),
        );
      return fetch(input, init);
    });
    return () => mock.mockRestore();
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add at this position' }),
    );
    await userEvent.click(
      page.getByRole('button', { name: /Branch a parallel path/ }),
    );
    await userEvent.click(
      await page.findByRole('button', { name: /Add Oxidal Echo/i }),
    );
    const confirm = within(
      page.getByRole('dialog', { name: 'Play an unsaved Oxidal preset?' }),
    );
    await expect(
      confirm.getByText(/Your current edits go with the sounding chain/),
    ).toBeVisible();
    await userEvent.click(
      confirm.getByRole('button', { name: 'Add and play' }),
    );
    await expect(await canvas.findByRole('status')).toHaveTextContent(
      'Added Oxidal Echo',
    );
  },
};

function OxidalConnectionChooser() {
  const [choice, setCanvasChoice] =
    useState<RigViewProps['rig']['canvasChoice']>(null);
  return (
    <>
      <Button
        onClick={() =>
          setCanvasChoice({
            kind: 'gap',
            at: { split: 'scene-input', path: 1, index: 1 },
          })
        }
      >
        Add after GxRat
      </Button>
      <RigChainSurfaceChooser
        {...({
          rig: { canvasChoice: choice, setCanvasChoice },
          vm: {
            state: {
              configured: { stream: { input: { sample_rate: 48000 } } },
            },
          },
        } as unknown as RigViewProps)}
      />
    </>
  );
}

export const OxidalConnection: StoryObj = {
  name: 'Oxidal rig connection',
  render: () => <OxidalConnectionChooser />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add after GxRat' }),
    );
    const sheet = page.getByRole('dialog', { name: 'Add a block' });
    await expect(
      within(sheet).getByRole('button', { name: /^Effect/ }),
    ).toBeVisible();
    await userEvent.click(
      within(sheet).getByRole('button', { name: /Branch a parallel path/ }),
    );
    const branch = page.getByRole('dialog', { name: 'Add to a parallel path' });
    await expect(
      within(branch).getByRole('button', { name: /^Effect/ }),
    ).toBeVisible();
  },
};
