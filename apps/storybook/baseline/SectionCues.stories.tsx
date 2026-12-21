// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { CueStrip } from '../../web/src/components/media/CueStrip';
import { SectionPanel } from '../../web/src/components/media/SectionPanel';
import type { LoopRange, SectionCue } from '../../web/src/generated/contract';

const meta = {
  title: 'Focus/Player/Section cues',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;
const track = {
  id: 'song',
  title: 'After Hours',
  rate: 48000,
  frames: 48000 * 180,
  channels: 2,
  trimDb: 0,
};
function Example({
  empty = false,
  compact = false,
}: {
  empty?: boolean;
  compact?: boolean;
}) {
  const [frame, seek] = useState(48000 * 32);
  const [range, loop] = useState<LoopRange | null>(null);
  const [cues, save] = useState<SectionCue[]>(
    empty
      ? []
      : ['Intro', 'Verse', 'Chorus', 'Solo'].map((name, i) => ({
          asset: track.id,
          frames: track.frames,
          rate: track.rate,
          a: [0, 12, 30, 76][i]! * 48000,
          b: i === 2 ? 48 * 48000 : null,
          name,
          scene: ['Clean', 'Push', 'Beef', 'Lead'][i],
        })),
  );
  return (
    <div className="mx-auto grid max-w-sm gap-3 bg-raised p-4 text-foreground">
      <h2 className="font-semibold">Section cues</h2>
      {compact ? (
        <CueStrip
          track={track}
          source={track.id}
          cues={cues}
          frame={frame}
          active={range}
          pending={false}
          seek={seek}
          loop={(next) => {
            loop(next);
            if (next) seek(next.a);
          }}
        />
      ) : (
        <SectionPanel
          sheet={{
            title: track.title,
            id: 'demo',
            revision: 'demo',
            format: 'markdown',
            source: '## Intro\n## Verse\n## Chorus\n## Solo',
            section_cues: cues,
          }}
          track={track}
          source={track.id}
          frame={frame}
          selection={range ?? { a: 76 * 48000, b: 92 * 48000 }}
          active={range}
          pending={false}
          protectedMode={false}
          seek={seek}
          loop={(next) => {
            loop(next);
            if (next) seek(next.a);
          }}
          save={async (next) => {
            save(next);
            return true;
          }}
        />
      )}
    </div>
  );
}
export const Rehearsal: StoryObj = {
  render: () => <Example />,
  play: async ({ canvasElement }) => {
    const app = within(canvasElement);
    await userEvent.click(app.getByRole('button', { name: 'Loop' }));
    await expect(app.getByRole('button', { name: 'End loop' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  },
};
export const NewCue: StoryObj = {
  render: () => <Example empty />,
  play: async ({ canvasElement }) => {
    const app = within(canvasElement);
    await userEvent.click(app.getByRole('button', { name: 'Save A–B' }));
    await userEvent.click(app.getByRole('button', { name: '4 · Solo' }));
    await userEvent.type(
      app.getByLabelText('Scene reminder (optional)'),
      'Lead',
    );
    await userEvent.click(app.getByRole('button', { name: 'Save cue' }));
    await expect(await app.findByText('Scene · Lead')).toBeVisible();
  },
};

export const Compact: StoryObj = {
  render: () => <Example compact />,
  play: async ({ canvasElement }) => {
    const app = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(app.getByRole('button', { name: /Now · Chorus/ }));
    await userEvent.click(
      within(await body.findByRole('group', { name: 'Solo / Lead' })).getByRole(
        'button',
        { name: 'Cue' },
      ),
    );
    await expect(await app.findByText('Now · Solo / Lead')).toBeVisible();
  },
};
