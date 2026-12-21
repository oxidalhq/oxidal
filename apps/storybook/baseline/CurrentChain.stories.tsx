// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  Lightning,
  SpeakerHifi,
  Waveform,
  WaveSine,
} from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { Caption } from '@oxidal/design-system/components/text';
import { previewOf } from '@oxidal/design-system/lib/preview';
import { Chain } from '@oxidal/design-system/widgets/chain';

import {
  PARALLEL,
  SERIAL,
} from '../../../packages/ui/src/patterns/rig.fixtures';
// The product's current chain view, drawn with its own CSS, for comparison.
import { ChainView } from '../../web/src/ChainView';
import type { RigLaneVM } from '../../web/src/rigChain';

/**
 * The chain as the product draws it today (`apps/web/src/ChainView.tsx`)
 * beside the new one, with the same rig. The owner judges D-4 here.
 */
const meta: Meta = {
  id: 'baseline-current-chain-view',
  title: 'Classic/Rig/Current chain view',
  parameters: {
    layout: 'padded',
    // The product's current ChainView names its tiles with an aria-label that
    // leaves out their visible text (WCAG 2.5.3, Label in Name). Recorded as a
    // finding; the new chain fixes it. Reported, not failed, here.
    a11y: { test: 'todo' },
  },
};
export default meta;

const FACES = {
  amp: <SpeakerHifi aria-hidden="true" />,
  cab: <Waveform aria-hidden="true" />,
  pedal: <Lightning aria-hidden="true" />,
  time: <WaveSine aria-hidden="true" />,
  mod: <WaveSine aria-hidden="true" />,
  lv2: <Lightning aria-hidden="true" />,
} as const;

function toCurrent(lanes: typeof SERIAL): RigLaneVM[] {
  return lanes.map((lane) => ({
    id: lane.id,
    input: 'in',
    name: lane.name,
    blocks: lane.blocks.map((block) => ({
      id: block.id,
      label: block.label,
      kind: block.kind,
      on: block.on,
      face: FACES[block.kind],
    })),
  }));
}

function SideBySide({
  lanes,
  parallel,
}: {
  lanes: typeof SERIAL;
  parallel?: boolean;
}) {
  const [selected, setSelected] = useState<string>(lanes[0]!.blocks[0]!.id);
  return (
    <div className="grid gap-8">
      <div className="grid gap-2">
        <Caption className="small-caps">Current (apps/web ChainView)</Caption>
        <ChainView
          lanes={toCurrent(lanes)}
          parallel={parallel}
          selected={selected}
          onSelect={setSelected}
          label="Signal chain"
        />
      </div>
      <div className="grid gap-2">
        <Caption className="small-caps">New (widgets/chain)</Caption>
        <Chain
          lanes={lanes.map((lane) => ({
            ...lane,
            blocks: lane.blocks.map((block) => ({
              ...block,
              preview: previewOf(block),
            })),
          }))}
          parallel={parallel}
          selected={selected}
          onSelect={setSelected}
        />
      </div>
    </div>
  );
}

export const Serial: StoryObj = { render: () => <SideBySide lanes={SERIAL} /> };
export const Parallel: StoryObj = {
  render: () => <SideBySide lanes={PARALLEL} parallel />,
};
