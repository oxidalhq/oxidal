import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { BankPrograms } from './bank-programs';

const meta = {
  title: 'Focus/Stage/Gapless Bank programs',
  component: BankPrograms,
  parameters: { layout: 'padded' },
  args: {
    name: 'SINCO MIDI 1',
    input: 'hw:SINCO,0,0',
    channel: 1,
    rigs: [
      { id: 'blues', name: 'Beefy Blues Stack Dual' },
      { id: 'blue', name: 'Blue Hammer' },
    ],
    disabled: false,
    onSave: () => {},
  },
} satisfies Meta<typeof BankPrograms>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Chocolate: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.selectOptions(
      canvas.getByLabelText('Program layout'),
      'chocolate',
    );
    await expect(canvas.getByLabelText(/A · Program 5/)).toHaveValue('blues');
    await expect(canvas.getByLabelText(/D · Program 8/)).toHaveValue('');
  },
};
export const Custom: Story = {
  args: {
    name: 'MIDI 2',
    channel: 0,
    profile: {
      input: 'hw:SINCO,0,0',
      channel: 4,
      scenes: 6,
      entries: ['blue', 'missing', 'blues', null],
    },
  },
};
