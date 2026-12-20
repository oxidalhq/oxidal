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

export const ReplacedRig: Story = {
  args: {
    profile: {
      input: 'hw:SINCO,0,0',
      channel: 1,
      scenes: 4,
      chocolate: true,
      entries: ['blues', 'removed', null, null],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Match bank order' }),
    );
    await expect(canvas.getByLabelText(/B · Program 6/)).toHaveValue('blue');
    await expect(
      canvas.getByRole('button', { name: 'Save program layout' }),
    ).toBeEnabled();
  },
};

export const TenPrograms: Story = {
  args: {
    name: 'MIDI Captain',
    rigs: Array.from({ length: 6 }, (_, i) => ({
      id: 'rig' + i,
      name: 'Rig ' + (i + 1),
    })),
    profile: {
      input: 'hw:Captain,0,0',
      channel: 1,
      scenes: 4,
      entries: ['removed', null, null, null, null, null],
    },
    input: 'hw:Captain,0,0',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Match bank order' }),
    );
    await expect(canvas.getByLabelText(/^Program 10/)).toHaveValue('rig5');
    await expect(canvas.queryByText(/Press C\+D/)).toBeNull();
  },
};
