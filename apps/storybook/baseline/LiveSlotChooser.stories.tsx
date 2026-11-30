import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '@oxidal/design-system/components/button';

import { RigChainSurfaceChooser } from '../../web/src/features/rig/RigChainSurfaceChooser';
import type { RigViewProps } from '../../web/src/features/rig/useMixedRigSession';
import { SlotChooser } from '../../web/src/SlotChooser';

/** The actual native Rig chooser, shown with a free model position. */
const meta: Meta = {
  title: 'Product/Rig insertion chooser',
  parameters: { layout: 'padded' },
};
export default meta;

function NativeChooser({
  choosePosition = false,
}: {
  choosePosition?: boolean;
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
          modified={false}
          allowEffects
          choosePosition={choosePosition}
          newPreset
          onCancel={() => setOpen(false)}
          onModel={(format) => {
            setChoice(`Selected ${format.toUpperCase()}`);
            setOpen(false);
          }}
          onEffect={() => setOpen(false)}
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
