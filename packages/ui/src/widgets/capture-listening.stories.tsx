// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import {
  BrowserListeningDemo,
  CaptureReferencesDemo,
} from './capture-listening.demo';

export default {
  id: 'levels-capture-listening',
  title: 'Shared/Widgets/Capture listening',
  parameters: { layout: 'padded' },
} satisfies Meta;

export const CaptureReferences: StoryObj = {
  render: () => <CaptureReferencesDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reference = canvas.getByRole('spinbutton', {
      name: 'Interface input reference (dBu)',
    });
    await userEvent.type(reference, '-10');
    await expect(reference).toHaveValue(-10);
    await expect(canvas.getByText('Applied guitar trim -6.0 dB')).toBeVisible();
    await expect(canvas.getAllByText('Capture output Unknown')).toHaveLength(2);
  },
};

export const BrowserAudition: StoryObj = {
  render: () => <BrowserListeningDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Open browser audition' }),
    );
    const measure = canvas.getByRole('button', { name: 'Measure pair' });
    await expect(measure).toBeDisabled();
    const first = canvas.getByLabelText('Reamp A');
    const clean = await within(first).findByRole('option', {
      name: /^Short phrase · Clean/,
    });
    await userEvent.selectOptions(first, clean);
    await userEvent.selectOptions(canvas.getByLabelText('Reamp B'), 'lead');
    await userEvent.click(measure);
    await expect(
      await canvas.findByText('B · -18.0 dBFS RMS · -6.0 dB browser trim'),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('checkbox', { name: 'Match browser playback' }),
    );
    await expect(
      canvas.getByText('B · -18.0 dBFS RMS · 0.0 dB browser trim'),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Close audition' }),
    );
    await expect(canvas.queryByRole('button', { name: 'Play A' })).toBeNull();
  },
};
