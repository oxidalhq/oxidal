// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { SignInDetails } from './saved-secret';

const after = (text: string) => () =>
  new Promise<string>((done) => setTimeout(() => done(text), 150));

const meta = {
  title: 'Focus/Device/Saved passwords',
  component: SignInDetails,
  args: {
    username: 'oxidal',
    networks: [
      {
        id: 'hotspot',
        name: 'Oxidal',
        hotspot: true,
        reveal: after('example-hotspot-pass'),
      },
      { id: 'home', name: 'Home Wi-Fi', reveal: after('example home pass') },
    ],
    signIn: after('abcd-efgh-jkmn-pqrs-tuvw'),
  },
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-2xl p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SignInDetails>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Hidden: Story = {};

export const Shown: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.queryByText('example-hotspot-pass')).toBeNull();
    for (const name of ['Oxidal', 'Home Wi-Fi'])
      await userEvent.click(
        page.getByRole('button', { name: 'Show the password for ' + name }),
      );
    await expect(await page.findByText('example-hotspot-pass')).toBeVisible();
    await expect(await page.findByText('example home pass')).toBeVisible();
  },
};

/** An older card holds the sign-in password only as a one-way code. */
export const PasswordNotKept: Story = { args: { signIn: undefined } };

export const CannotRead: Story = {
  args: {
    networks: [
      { id: 'home', name: 'Home Wi-Fi', reveal: () => Promise.reject() },
      {
        id: 'cafe',
        name: 'Cafe',
        reveal: () =>
          Promise.reject(new Error('This network has no saved password')),
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(
      page.getByRole('button', { name: 'Show the password for Home Wi-Fi' }),
    );
    await expect(
      await page.findByText(/Oxidal could not read it/),
    ).toBeVisible();
    await userEvent.click(
      page.getByRole('button', { name: 'Show the password for Cafe' }),
    );
    await expect(
      await page.findByText('This network has no saved password'),
    ).toBeVisible();
  },
};
