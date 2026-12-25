// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';

import { FocusConnection, FocusLoading } from './focus-loading';

export default {
  title: 'Focus/Experience/Loading',
  component: FocusLoading,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof FocusLoading>;

export const Switching: StoryObj<typeof FocusLoading> = {
  args: {
    label: 'Changing to Midnight Run…',
    detail: 'Waiting for the audio engine…',
  },
};
export const LoadingGraph: StoryObj<typeof FocusLoading> = {
  args: { label: 'Loading signal path…', detail: 'Audio running' },
};

export const Startup: StoryObj<typeof FocusLoading> = {
  args: { label: 'Loading the rig…', startup: true },
};

export const Reconnecting: StoryObj = {
  render: () => (
    <div className="focus-stage relative min-h-dvh">
      <FocusConnection />
    </div>
  ),
};
