// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { ChangeScope, type ChangeScopeValue } from './change-scope';

/** Where a change goes: the whole preset, or the scene playing now. */
const meta: Meta = {
  id: 'widgets-change-scope',
  title: 'Shared/Widgets/Change scope',
  parameters: { layout: 'padded' },
};
export default meta;

function Demo() {
  const [scope, setScope] = React.useState<ChangeScopeValue>('preset');
  return (
    <ChangeScope
      scope={scope}
      sceneName="Chorus"
      sceneColour="var(--scene-2, #2f7d6b)"
      onScope={setScope}
      onEditScenes={() => {}}
    />
  );
}

function KnobDemo() {
  const [scope, setScope] = React.useState<ChangeScopeValue>('scene');
  return (
    <ChangeScope
      scope={scope}
      sceneName="Chorus"
      sceneColour="var(--scene-2, #2f7d6b)"
      presetName="All scenes"
      sceneAbout="Chorus keeps its own knobs and its block on or off. Moving or removing a block changes every scene."
      onScope={setScope}
      onEditScenes={() => {}}
    />
  );
}

/** Beside a block's knobs: a turned knob belongs to the scene that plays. */
export const ThisSceneOrAllScenes: StoryObj = {
  name: 'Knobs: this scene or all scenes',
  render: () => <KnobDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: /^Changes: Chorus only/ }),
    );
    await userEvent.click(
      await page.findByRole('radio', { name: 'All scenes' }),
    );
    await expect(
      await canvas.findByRole('button', { name: /^Changes: all scenes/ }),
    ).toBeVisible();
  },
};

export const WholePresetOrOneScene: StoryObj = {
  name: 'Whole preset or one scene',
  render: () => <Demo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: /^Changes: whole preset/ }),
    );
    await userEvent.click(
      await page.findByRole('radio', { name: 'This scene' }),
    );
    await expect(
      await canvas.findByRole('button', { name: /^Changes: Chorus only/ }),
    ).toBeVisible();
  },
};
