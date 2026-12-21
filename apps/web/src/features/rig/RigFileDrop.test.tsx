// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { importPreset, presetBlocks } from '../../api';
import { RigFileDrop } from './RigFileDrop';
import type { RigViewProps } from './useMixedRigSession';

vi.mock('../../api', () => ({
  importPreset: vi.fn(),
  presetBlocks: vi.fn(),
}));
/** What the device reads from each saved file: this many model blocks. */
const models = (count: number) =>
  vi.mocked(presetBlocks).mockImplementation(async (sha) =>
    Array.from({ length: count }, (_, i) => ({
      id: `${sha}-${i}`,
      lane: 'left',
      kind: 'nam',
      title: '',
      gear: '',
    })),
  );
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function setup(
  role?: 'amp' | 'cab',
  enabled = true,
  override: Record<string, unknown> = {},
  frames = 64,
) {
  const rig = {
    setPicker: vi.fn(),
    insertBlock: vi.fn(),
    addScenes: vi.fn(),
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
    ...override,
    state: {
      configured: { stream: { output: { period_frames: frames } } },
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
      <button
        data-preset-gap={JSON.stringify({ split: null, path: 0, index: 1 })}
      >
        Gap
      </button>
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

const files = ['One.t3kpreset', 'Two.T3KPRESET'].map(
  (name) => new File(['test'], name),
);
it.each(['Canvas', 'Gap'])(
  'imports sequentially then applies one confirmed group on %s',
  async (target) => {
    const { rig, drop } = setup(target === 'Gap' ? 'amp' : undefined);
    vi.mocked(importPreset).mockImplementation(
      async (f) => ({ name: f.name, sha256: f.name }) as never,
    );
    drop(files, target);
    fireEvent.click(screen.getByText('Import presets'));
    const add = await screen.findByText('Add parallel paths');
    expect(vi.mocked(importPreset).mock.calls.map((args) => args[0])).toEqual(
      files,
    );
    expect(rig.insertBlock).not.toHaveBeenCalled();
    fireEvent.click(add);
    expect(rig.insertBlock).toHaveBeenCalledTimes(1);
    expect(rig.insertBlock).toHaveBeenCalledWith(
      { split: null, path: 0, index: target === 'Gap' ? 1 : 0 },
      files.map((f) =>
        expect.objectContaining({
          kind: 'native',
          source: { kind: 'original', preset: f.name },
        }),
      ),
    );
  },
);
it('rejects mixed drops and missing connections before uploading', () => {
  const { drop } = setup('amp');
  drop([...files, new File(['bad'], 'cab.wav')], 'Gap');
  expect(screen.getByRole('alert')).toHaveTextContent('cab.wav');
  fireEvent.click(screen.getByText('Close'));
  drop(files, 'Canvas');
  expect(screen.getByRole('alert')).toHaveTextContent('connection');
  expect(importPreset).not.toHaveBeenCalled();
});
it('keeps the chain intact after a corrupt second file', async () => {
  const { drop, rig } = setup();
  vi.mocked(importPreset)
    .mockResolvedValueOnce({ name: 'First' } as never)
    .mockRejectedValueOnce(new Error('invalid'));
  drop(files, 'Canvas');
  fireEvent.click(screen.getByText('Import presets'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Two.T3KPRESET');
  expect(rig.insertBlock).not.toHaveBeenCalled();
});

it.each(['Canvas', 'Gap'])(
  'keeps the rig playing if a path has no embedded models on %s',
  async (target) => {
    const { rig, drop } = setup(target === 'Gap' ? 'amp' : undefined);
    vi.mocked(importPreset).mockImplementation(
      async (f) =>
        ({
          name: f.name,
          sha256: f.name,
          block_count: 3,
          embedded_bytes: f === files[0] ? 512 : 0,
        }) as never,
    );
    drop(files, target);
    fireEvent.click(screen.getByText('Import presets'));
    const warning = await screen.findByText('Missing model files');
    expect(warning.parentElement).toHaveTextContent('Two.T3KPRESET');
    const add = screen.getByText('Add parallel paths');
    expect(add).toBeDisabled();
    fireEvent.click(add);
    expect(rig.insertBlock).not.toHaveBeenCalled();
    expect(importPreset).toHaveBeenCalledTimes(2);
  },
);
it('keeps a single reference-only import in Library without offering playback', async () => {
  const { rig, drop } = setup();
  vi.mocked(importPreset).mockResolvedValue({
    name: 'One',
    sha256: 'one',
    block_count: 1,
    embedded_bytes: 0,
  } as never);
  drop([files[0]!], 'Canvas');
  fireEvent.click(screen.getByText('Import preset'));
  expect(await screen.findByRole('alert')).toHaveTextContent('No model files');
  expect(screen.getByText('Play preset')).toBeDisabled();
  expect(rig.choose).not.toHaveBeenCalled();
});

it('takes presets into a stopped rig but asks for audio before a model change', async () => {
  const stopped = { running: false, draft: true, structureDisabled: false };
  const { rig, drop } = setup('amp', true, stopped);
  vi.mocked(importPreset).mockImplementation(
    async (f) =>
      ({
        name: f.name,
        sha256: f.name,
        block_count: 2,
        embedded_bytes: 512,
      }) as never,
  );
  drop(files, 'Gap');
  fireEvent.click(screen.getByText('Import presets'));
  fireEvent.click(await screen.findByText('Add parallel paths'));
  expect(rig.insertBlock).toHaveBeenCalledTimes(1);
  cleanup();
  const again = setup('amp', true, stopped);
  again.drop([new File(['ok'], 'amp.NAM')]);
  expect(screen.getByRole('alert')).toHaveTextContent('Resume audio');
  expect(again.rig.setPicker).not.toHaveBeenCalled();
});

it.each([2, 20])(
  'adds presets of %s blocks each, with an estimate only when heavy',
  async (blocks) => {
    const { rig, drop } = setup('amp');
    vi.mocked(importPreset).mockImplementation(
      async (f) =>
        ({
          name: f.name,
          sha256: f.name,
          block_count: 10,
          embedded_bytes: 512,
        }) as never,
    );
    models(blocks);
    drop(files, 'Gap');
    fireEvent.click(screen.getByText('Import presets'));
    const add = await screen.findByText('Add parallel paths');
    const dialog = add.closest('[role="dialog"]') ?? document.body;
    if (blocks > 10) {
      await waitFor(() =>
        expect(dialog).toHaveTextContent(
          'About 40 TONE3000 blocks play at once',
        ),
      );
      expect(dialog).toHaveTextContent('Playing is still allowed');
    } else {
      // Give the block read time to land before looking for a line that must not be there.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(dialog).not.toHaveTextContent('play at once');
    }
    // The old alarm is gone either way, and adding is never held back.
    expect(dialog).not.toHaveTextContent('interrupt audio');
    expect(add).toBeEnabled();
    fireEvent.click(add);
    expect(rig.insertBlock).toHaveBeenCalledTimes(1);
  },
);

describe('several presets on an empty rig', () => {
  const imported = async () => {
    vi.mocked(importPreset).mockImplementation(
      async (f) =>
        ({
          name: f.name.replace(/\.t3kpreset$/i, ''),
          sha256: f.name,
          block_count: 2,
          embedded_bytes: 512,
        }) as never,
    );
    fireEvent.click(screen.getByText('Import presets'));
    await screen.findByText('Add parallel paths');
  };

  it('plays them together unless the player picks scenes', async () => {
    const { rig, drop } = setup();
    drop(files, 'Canvas');
    await imported();
    expect(
      screen.getByRole('radiogroup', { name: 'How the presets play' }),
    ).toBeVisible();
    fireEvent.click(screen.getByText('Add parallel paths'));
    expect(rig.insertBlock).toHaveBeenCalledTimes(1);
    expect(rig.addScenes).not.toHaveBeenCalled();
  });

  it('adds them as scenes named after their presets', async () => {
    const { rig, drop } = setup();
    drop(files, 'Canvas');
    await imported();
    fireEvent.click(screen.getByRole('radio', { name: 'Scenes' }));
    expect(
      screen.getByText(/One preset plays at a time/, { exact: false }),
    ).toBeVisible();
    fireEvent.click(screen.getByText('Add as scenes'));
    expect(rig.insertBlock).not.toHaveBeenCalled();
    expect(rig.addScenes).toHaveBeenCalledTimes(1);
    const effects = rig.addScenes.mock.calls[0]![0] as { name: string }[];
    expect(effects.map((e) => e.name)).toEqual(
      files.map((f) => f.name.replace(/\.t3kpreset$/i, '')),
    );
  });

  it('offers no choice when the rig already has blocks', async () => {
    const { drop } = setup('amp');
    drop(files, 'Gap');
    await imported();
    expect(
      screen.queryByRole('radiogroup', { name: 'How the presets play' }),
    ).toBeNull();
  });
});
