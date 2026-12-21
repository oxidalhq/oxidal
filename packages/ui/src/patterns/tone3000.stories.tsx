// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import { BlockFullEditor } from '../widgets/block-editor';
import { pitch } from './rig.fixtures';
import { Tone3000Account } from './tone3000';
import { GetTonesDemo, Tone3000AccountDemo } from './tone3000.demo';

/** Sign in to TONE3000 on the device, and get tones with plain-word failures. */
const meta: Meta = {
  id: 'patterns-tone3000',
  title: 'Classic/Tones/TONE3000',
  parameters: { layout: 'padded' },
};
export default meta;

export const SignIn: StoryObj = {
  name: 'Sign in with a code',
  render: () => <Tone3000AccountDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByLabelText(
      'Publishable API key',
    ) as HTMLInputElement;
    const community = input.value;
    await expect(community).toMatch(/^t3k_pub_/);
    await userEvent.clear(input);
    await userEvent.type(input, 't3k_cs_fixture');
    await expect(
      canvas.getByRole('button', { name: 'Sign in to TONE3000' }),
    ).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, community);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Sign in to TONE3000' }),
    );
    await expect(await canvas.findByText('WXKD-4821')).toBeVisible();
    await expect(
      await canvas.findByText(
        /Signed in as jane.capture/,
        {},
        { timeout: 4000 },
      ),
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: 'Profile & Tones' }),
    ).toHaveAttribute('href', 'https://www.tone3000.com/jane.capture');
  },
};

function PitchEditor() {
  const [block, setBlock] = useState(() => pitch('pitch'));
  return (
    <BlockFullEditor
      block={block}
      onControl={(id, value) =>
        setBlock((old) => ({
          ...old,
          controls: old.controls.map((c) =>
            c.id === id ? { ...c, value } : c,
          ),
        }))
      }
    />
  );
}
export const PitchMix: StoryObj = {
  render: () => <PitchEditor />,
  play: async ({ canvasElement }) => {
    const controls = within(
      within(canvasElement).getByRole('group', { name: 'Block parameters' }),
    );
    const mix = controls.getByRole('slider', { name: 'Pitch mix' });
    mix.focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(mix).toHaveAttribute('aria-valuenow', '99');
  },
};
export const ConnectedIos: StoryObj = {
  render: () => (
    <Tone3000Account
      ios
      state="connected"
      user="jane.capture"
      onSignOut={() => {}}
      onSignIn={() => {}}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: 'Delete TONE3000 account',
      }),
    ).toHaveAttribute(
      'href',
      'https://www.tone3000.com/settings/delete-account',
    );
  },
};

function Get() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Get tones…</Button>
      <GetTonesDemo open={open} onOpenChange={setOpen} />
    </>
  );
}

export const GetWithAFailure: StoryObj = {
  name: 'Get tones, one fails, try again',
  render: () => <Get />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await page.findByRole('button', { name: 'Download all' }),
    );
    await expect(
      await page.findByRole('alert', {}, { timeout: 4000 }),
    ).toHaveTextContent('TONE3000 is busy');
    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    await expect(
      await page.findByText(/Ready\. The tones are in/, {}, { timeout: 4000 }),
    ).toBeVisible();
  },
};
