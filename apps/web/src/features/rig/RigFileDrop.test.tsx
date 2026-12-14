import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { importPreset } from '../../api';
import { RigFileDrop } from './RigFileDrop';
import type { RigViewProps } from './useMixedRigSession';

vi.mock('../../api', () => ({ importPreset: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function setup(role?: 'amp' | 'cab', enabled = true) {
  const rig = {
    setPicker: vi.fn(),
    choose: vi.fn(),
    matching: {
      manifest: {
        tone3000: { instances: [{ id: 'p', processingRole: role }] },
      },
    },
  };
  const vm = {
    running: true,
    nodes: role ? [{ id: 'node', kind: 'tone3000', instance: 'p' }] : [],
    state: {
      control: {
        eq: [
          {
            node: 'node',
            blocks: [{ block_id: 'first' }, { block_id: 'second' }],
          },
        ],
      },
    },
    laneTarget: (tile: string) =>
      tile === 'node::second' ? { node: 'node', block: 'second' } : undefined,
    nativeTiles: () => [{ id: 'node::second', label: 'Second model' }],
  };
  const props = { rig, vm } as unknown as RigViewProps;
  render(
    <RigFileDrop enabled={enabled} measure={null} {...props}>
      <div data-block="node::second">
        <span>Block</span>
      </div>
      <div>Canvas</div>
    </RigFileDrop>,
  );
  const drop = (files: File[], target = 'Block') =>
    fireEvent.drop(screen.getByText(target), {
      dataTransfer: { types: ['Files'], files },
    });
  return { rig, drop };
}
it.each([
  ['amp', 'amp.NAM', 'nam'],
  ['cab', 'IR.WAV', 'ir'],
] as const)(
  'opens the same picker for a file dropped on the second %s tile',
  (role, name, format) => {
    const { rig, drop } = setup(role);
    const file = new File(['ok'], name);
    expect(drop([file])).toBe(false);
    expect(rig.setPicker).toHaveBeenCalledWith(
      expect.objectContaining({
        node: 'node',
        target: 'second',
        format,
        droppedFile: file,
        insert: false,
      }),
    );
    expect(rig.choose).not.toHaveBeenCalled();
  },
);
it.each([
  ['bad.nam', 'ok'],
  ['cab.wav', ''],
  ['whole.t3kpreset', 'ok'],
  ['song.mp3', 'ok'],
])(
  'keeps playback unchanged for an incompatible %s file on a cab',
  (name, body) => {
    const { rig, drop } = setup('cab');
    drop([new File([body], name!)]);
    expect(screen.getByRole('alert')).toBeVisible();
    expect(importPreset).not.toHaveBeenCalled();
    expect(rig.setPicker).not.toHaveBeenCalled();
  },
);
it.each(['file picker', 'drop'])(
  'imports the original from an empty rig by %s and waits for Play',
  async (mode) => {
    const { rig, drop } = setup();
    const file = new File(['original'], 'Chain.t3kpreset');
    vi.mocked(importPreset).mockResolvedValue({
      name: 'Chain',
      sha256: 'hash',
    } as never);
    if (mode === 'drop') drop([file], 'Canvas');
    else
      fireEvent.change(screen.getByLabelText('Import .t3kpreset'), {
        target: { files: [file] },
      });
    expect(importPreset).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Import preset' }));
    const play = await screen.findByRole('button', { name: 'Play preset' });
    expect(importPreset).toHaveBeenCalledWith(file, expect.any(AbortSignal));
    expect(rig.choose).not.toHaveBeenCalled();
    fireEvent.click(play);
    expect(rig.choose).toHaveBeenCalledWith({
      name: 'Chain',
      id: 'hash',
      origin: 'tone3000',
      kind: 'tone3000',
      owned: false,
    });
  },
);
it('ignores the Classic canvas and internal drag gestures', () => {
  const { rig, drop } = setup('amp', false);
  expect(drop([new File(['x'], 'amp.nam')])).toBe(true);
  expect(rig.setPicker).not.toHaveBeenCalled();
});
