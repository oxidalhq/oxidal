import { expect, it } from 'vitest';

import type { RigAudioState } from '../../api';
import { bankController } from './bankController';

const profiles = [
  {
    input: 'hw:SINCO,0,0',
    channel: 1,
    scenes: 4,
    chocolate: true,
    entries: ['rig2', null, 'rig1', 'rig1'],
  },
];
function control(program: number, changed = false) {
  return {
    midi: {
      input_ports: ['hw:Other,0,0', 'hw:SINCO,0,0'],
      connected: true,
      sources: [{ connected: true }],
      recent: [
        { source: 1, message: { kind: 'program', channel: 1, program } },
        { source: 0, message: { kind: 'program', channel: 1, program: 6 } },
        ...(changed
          ? [
              {
                source: 1,
                message: {
                  kind: 'control',
                  controller: 3,
                  channel: 1,
                  value: 5,
                },
              },
            ]
          : []),
      ],
    },
    scenes: { scenes: [{ name: 'Clean' }, { name: 'Blues' }] },
  } as unknown as NonNullable<RigAudioState['control']>;
}

it('reports only a confirmed Chocolate page, with rig IDs independent of scene positions', () => {
  const result = bankController(profiles, control(0));
  expect(result?.page).toBe('01 · Scenes');
  expect(result?.scenes).toEqual([
    'A · Clean',
    'B · Blues',
    'C · No scene',
    'D · No scene',
  ]);
  expect(result?.binding('rig1')).toBe('C/D');
  expect(result?.binding('rig2')).toBe('A');
  expect(bankController(profiles, control(4))?.page).toBe('02 · Rigs');
  expect(bankController(profiles, control(4, true))?.page).toBe('Page unknown');
  expect(bankController(profiles, control(8))?.page).toBe('03 · Unassigned');
  expect(bankController([], control(0))).toBeNull();
});

it('guides scene-free rigs back to the rig page and reports unused pages without inventing scenes', () => {
  for (const program of [0, 3, 4, 7, 8, 15]) {
    const result = bankController(profiles, {
      ...control(program),
      scenes: null,
    });
    expect(result?.scenes).toEqual([]);
    expect(result?.binding('rig2')).toBe('A');
    if (program < 4) expect(result?.hint).toContain('Press C+D');
    else if (program < 8) expect(result?.hint).toContain('Stay on 02');
    else expect(result?.hint).toContain('Press A+B');
  }
  expect(bankController(profiles, control(15))?.page).toBe('04 · Unassigned');
  expect(bankController(profiles, control(15, true))?.page).toBe(
    'Page unknown',
  );
});

it('keeps the confirmed page on a rig switch and waits for fresh evidence after reconnect', () => {
  const playing = control(5);
  const switched = { ...playing, source_revision: 'other-rig' };
  const page = () => bankController(profiles, switched)?.page;
  expect(page()).toBe('02 · Rigs');
  const midi = switched.midi!;
  midi.sources![0]!.connected = false;
  expect(page()).toBe('Disconnected');
  midi.recent = midi.recent?.filter((event) => event.source !== 1) ?? [];
  midi.sources![0]!.connected = true;
  expect(page()).toBe('Page unknown');
  switched.midi = control(1).midi;
  expect(page()).toBe('01 · Scenes');
});
