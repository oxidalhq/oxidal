// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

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
      { id: 'blues', name: 'Beefy Blues Stack · Brutal' },
      { id: 'blue', name: 'Blue Hammer · Half Step' },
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
    await expect(
      canvas.queryByRole('radio', { name: 'Auto Scene' }),
    ).toBeNull();
    await userEvent.selectOptions(
      canvas.getByLabelText('Program layout'),
      'chocolate',
    );
    await expect(canvas.getByLabelText(/A · Program 5/)).toHaveValue('blues');
    await expect(canvas.getByLabelText(/D · Program 8/)).toHaveValue('');
    const pages = canvas.getByLabelText('Rig pages');
    await expect(pages).toHaveValue('1');
    await userEvent.selectOptions(pages, '2');
    await userEvent.selectOptions(
      canvas.getByLabelText('03 · A · Program 9'),
      'blue',
    );
    const manual = canvas.getByRole('radio', { name: 'Manual' });
    await expect(manual).toBeChecked();
    manual.focus();
    await userEvent.keyboard('{ArrowRight} ');
    await expect(
      canvas.getByRole('radio', { name: 'Auto Scene' }),
    ).toBeChecked();
    await expect(canvas.getByLabelText('01 · A · Program 1')).toHaveValue(
      'blues',
    );
    await expect(canvas.getByLabelText('02 · A · Program 5')).toHaveValue(
      'blue',
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'About Auto Scene for SINCO MIDI 1' }),
    );
    const page = within(canvasElement.ownerDocument.body);
    await expect(
      await page.findByRole('dialog', { name: 'Auto Scene for SINCO MIDI 1' }),
    ).toHaveTextContent(
      'Changing pages also returns the rig switches to normal.',
    );
    await userEvent.keyboard('{Escape}');
  },
};
export const Stage32: Story = {
  args: {
    profile: {
      input: 'hw:SINCO,0,0',
      channel: 1,
      chocolate: true,
      scenes: 4,
      entries: ['blue', null, null, null],
    },
    readStageLayout: async () =>
      Array.from({ length: 32 }, (_, i) =>
        i === 0 ? 'blues' : i === 8 ? 'blue' : null,
      ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Preview Stage 32' }),
    );
    await expect(
      await canvas.findByLabelText('01 · A · Program 1'),
    ).toHaveValue('blues');
    await expect(canvas.getByLabelText('03 · A · Program 9')).toHaveValue(
      'blue',
    );
    await expect(canvas.getByLabelText('08 · D · Program 32')).toHaveValue('');
    await expect(
      canvas.getByRole('radio', { name: 'Auto Scene' }),
    ).toBeChecked();
  },
};
export const Custom: Story = {
  args: {
    name: 'MIDI 2',
    channel: 0,
    profile: {
      input: 'hw:SINCO,0,0',
      channel: 4,
      auto_scene: true,
      scenes: 6,
      entries: ['blue', 'missing', 'blues', null],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const save = canvas.getByRole('button', { name: 'Save program layout' });
    await expect(save).toBeDisabled();
    await userEvent.selectOptions(
      canvas.getByLabelText('Rig switches per page'),
      '2',
    );
    await expect(canvas.getByLabelText('Page 02 · Program 9')).toHaveValue(
      'blues',
    );
    await expect(save).toBeEnabled();
    await userEvent.selectOptions(
      canvas.getByLabelText('Rig switches per page'),
      '0',
    );
    await expect(save).toBeDisabled();
    await expect(
      canvas.getByRole('radio', { name: 'Auto Scene' }),
    ).toBeChecked();
    await userEvent.click(canvas.getByRole('radio', { name: 'Manual' }));
    await expect(save).toBeEnabled();
    await userEvent.selectOptions(canvas.getByLabelText('Rig programs'), '0');
    await expect(
      canvas.queryByRole('radio', { name: 'Auto Scene' }),
    ).toBeNull();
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
