// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';

import { CanvasRigSample } from './rig-canvas.demo';
import { WorkbenchSample } from './rig-samples.demo';
import { InstrumentSample, PanelsSample } from './rig-samples-2.demo';

/**
 * Chain in the middle, scene tabs between it and the docked editor, side panels that minimise, peek and pin. Instrument adds the display bar and footswitch badges. Design samples with fixed example data; nothing is saved.
 */
const meta: Meta = {
  id: 'rig-layouts-layout-a-workbench',
  title: 'Classic/Layouts/Layout A - Workbench',
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj;

/** Chain, scene tabs and a docked editor in one viewport, with side panels. */
export const Workbench: Story = { render: () => <WorkbenchSample /> };

/** Display bar, chain with footswitch badges, scene tabs, docked editor, minimised panels. */
export const Instrument: Story = { render: () => <InstrumentSample /> };

/** Tablet and Fold: side panels peek over the chain and pin to dock. */
export const PanelsPeekAndPin: Story = { render: () => <PanelsSample /> };

/** Seven parallel paths on a canvas you pan and zoom like a map. Select a block and the view follows. */
export const BigRigPanAndZoom: Story = {
  render: () => <CanvasRigSample lanes={7} />,
};

/** A small rig fits and stays still: pan and zoom only matter when the chain is bigger than the space. */
export const SmallRigFits: Story = {
  render: () => <CanvasRigSample lanes={2} />,
};
