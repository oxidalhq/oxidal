import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, spyOn, userEvent, within } from 'storybook/test';

import { Button } from '@oxidal/design-system/components/button';
import { useChainCanvasControl } from '@oxidal/design-system/lib/chain-canvas-control';
import { ChainWorkspace } from '@oxidal/design-system/patterns/chain-workspace';

import type { RigAudioState } from '../../web/src/api';
import { RigHeader } from '../../web/src/features/rig/RigHeader';
import type { RigViewProps } from '../../web/src/features/rig/useMixedRigSession';

const meta: Meta = {
  title: 'Product/Rig working preset',
  parameters: { layout: 'padded' },
};
export default meta;

function WorkingRig() {
  const [working, setWorking] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [discardOpening, setDiscardOpening] = useState<RigAudioState | null>(
    null,
  );
  const canvas = useChainCanvasControl();
  const name = 'Oxidal · All-Night Atlas';
  const view = {
    rig: {
      actionsOpen,
      setActionsOpen,
      discardOpening,
      setDiscardOpening,
      copyOnEdit: working ? { sourceName: name } : null,
      matching: { manifest: { name } },
      revision: working ? 'working' : 'saved',
      resolveMixedCopy: () => setWorking(false),
    },
    vm: {
      draftCount: 0,
      running: true,
      state: { phase: 'running', device_owned: true },
    },
  } as unknown as RigViewProps;
  return (
    <div className="flex h-[32rem] min-w-0 flex-col gap-3">
      <RigHeader {...view} />
      <ChainWorkspace
        canvas={canvas}
        chainHeight={160}
        chain={
          <div className="grid h-full place-items-center bg-muted">
            <Button variant="outline" onClick={() => setWorking(true)}>
              Edit Roland JC 120
            </Button>
          </div>
        }
      >
        <div />
      </ChainWorkspace>
    </div>
  );
}

export const EditAndDiscard: StoryObj = {
  name: 'Unsaved changes keep the chain steady',
  render: () => <WorkingRig />,
  beforeEach: () => {
    const mock = spyOn(window, 'fetch').mockImplementation(async () =>
      Response.json(null, { status: 503 }),
    );
    return () => mock.mockRestore();
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const chain = canvas.getByRole('button', { name: 'Edit Roland JC 120' });
    await canvasElement.ownerDocument.fonts.ready;
    await canvas.findByRole('button', { name: 'Retry presets' });
    const workspace = canvasElement.querySelector(
      '[data-slot="chain-workspace"]',
    )!;
    const position = () => workspace.getBoundingClientRect().top;
    const before = position();
    await userEvent.click(chain);
    await expect(
      await canvas.findByText(/^Unsaved changes to Oxidal/),
    ).toHaveClass('sr-only');
    await expect(position()).toBe(before);
    await userEvent.click(
      canvas.getByRole('button', { name: 'More preset actions' }),
    );
    await userEvent.click(
      within(page.getByRole('dialog', { name: 'Preset actions' })).getByRole(
        'button',
        { name: /^Discard changes/ },
      ),
    );
    await userEvent.click(
      within(page.getByRole('dialog', { name: 'Discard changes?' })).getByRole(
        'button',
        { name: 'Discard edits and reload' },
      ),
    );
    await expect(canvas.queryByText(/^Unsaved changes to Oxidal/)).toBeNull();
    await expect(position()).toBe(before);
  },
};
