import type { Meta, StoryObj } from '@storybook/react-vite';

import { FocusLoading } from './focus-loading';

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
