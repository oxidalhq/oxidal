import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { RigChoosers } from './RigChoosers';
import type { RigViewProps } from './useMixedRigSession';

vi.mock('../../SlotChooser', () => ({
  SlotChooser: ({ onBranch }: { onBranch?: () => void }) => (
    <button onClick={onBranch}>Branch</button>
  ),
}));

it('branches after the containing TONE3000 chain at a native slot', () => {
  const setCanvasChoice = vi.fn();
  const setLaneSlot = vi.fn();
  render(
    <RigChoosers
      {...({
        rig: {
          laneSlot: { node: 'tone', target: 'empty' },
          setCanvasChoice,
          setLaneSlot,
        },
        vm: {
          editable: true,
          fullRoute: ['before', 'tone', 'after'],
          effectLanes: [{}],
          sceneLanes: [],
          state: {
            phase: 'running',
            configured: { stream: { input: { sample_rate: 48000 } } },
          },
        },
      } as unknown as RigViewProps)}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Branch' }));
  expect(setLaneSlot).toHaveBeenCalledWith(null);
  expect(setCanvasChoice).toHaveBeenCalledWith({
    kind: 'split',
    at: { split: null, path: 0, index: 2 },
  });
});
