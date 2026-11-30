import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '@oxidal/design-system/components/button';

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
