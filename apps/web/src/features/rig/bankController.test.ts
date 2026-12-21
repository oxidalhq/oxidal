// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { RigAudioState } from '../../api';
import { bankControllers } from './bankController';

function bankController(...args: Parameters<typeof bankControllers>) {
  return bankControllers(...args)[0] ?? null;
}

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

it('keeps identical programs on two separate ports independent even when profiles are saved in reverse order', () => {
  const second = {
    ...profiles[0]!,
    input: 'hw:Other,0,0',
    entries: ['rig1', 'rig2', null, null],
  };
  const state = control(6);
  const pair = [profiles[0]!, second];
  const [one, two] = bankControllers(pair, state);
  expect(one?.binding('rig2')).toBe('B');
  expect(two?.binding('rig2')).toBe('A');
  expect(one?.label).toContain('Input 1');
  expect(two?.label).toContain('Input 2');
  expect(bankControllers(pair, control(6, true)).map((c) => c.page)).toEqual([
    '02 · Rigs',
    'Page unknown',
  ]);
  state.midi!.connected = false;
  expect(bankControllers(pair, state).map((c) => c.page)).toEqual([
    'Disconnected',
    '02 · Rigs',
  ]);
});

it('keeps a custom ten-program layout independent of Chocolate pages and scene count', () => {
  const custom = {
    input: 'hw:Other,0,0',
    channel: 1,
    scenes: 4,
    entries: ['aa', 'bb', 'cc', 'dd', 'ee', 'ff'],
  };
  const state = control(15, true);
  const pair = [...profiles, custom];
  const [one, two] = bankControllers(pair, state);
  expect(one?.binding('cc')).toBe('P7');
  expect(one?.binding('ff')).toBe('P10');
  expect(one?.page).toBe('P7');
  expect(one?.hint).toBe('Scenes P1–P2 · Rigs P5–P10');
  expect(two?.page).toBe('Page unknown');
  const customOnly = (program: number) => {
    const test = control(program);
    return bankController([{ ...custom, input: profiles[0]!.input }], test);
  };
  expect(customOnly(3)?.page).toBe('P4 · No scene');
  expect(customOnly(10)?.page).toBe('P11 · Unassigned');
  expect(bankControllers(pair, { ...state, scenes: null })[0]?.hint).toBe(
    'This rig has no scenes. Rigs P5–P10',
  );
  expect(bankController([{ ...custom, channel: 2 }], state)?.page).toBe(
    'Programs',
  );
  expect(bankController([{ ...custom, scenes: 0 }], state)?.binding('aa')).toBe(
    'P1',
  );
});

it('respects empty custom slots and ignores learned messages', () => {
  const state = control(5);
  const custom = [{ ...profiles[0]!, chocolate: false }];
  expect(bankController(custom, state)?.page).toBe('P6 · Unassigned');
  state.midi!.recent![0]!.learned = true;
  expect(bankController(custom, state)?.page).toBe('Programs');
});

it('uses confirmed Auto Scene roles on the same page and releases stale ones', () => {
  const state = control(7);
  state.session = 'now';
  const multi = [
    {
      ...profiles[0]!,
      auto_scene: true,
      scenes: 0,
      entries: ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'],
    },
  ];
  const role = {
    input: profiles[0]!.input,
    map_revision: 'v',
    rig_session: 'now',
    page_start: 4,
    selected: 1,
  };
  const rig = bankController(multi, state);
  expect(rig?.page).toBe('02 · Rigs');
  expect(rig?.binding('eight')).toBe('02·D');
  const scenes = bankController(multi, state, [role]);
  expect(scenes?.page).toBe('02 · Scenes');
  expect(scenes?.binding('eight')).toBe('');
  expect(scenes?.binding('one')).toBe('01·A');
  expect(scenes?.scenes).toEqual(['A · Clean', 'B · Blues']);
  expect(scenes?.hint).toBe('Press B again for rigs.');
  expect(scenes?.autoScene).toBe('B again → Rigs');
  expect(bankController(multi, state, [])?.autoScene).toBe('Rigs');
  expect(
    bankController(multi, state, [{ ...role, selected: null }])?.autoScene,
  ).toBe('Pick a scene');
  expect(bankController(multi, state)?.autoScene).toBeUndefined();
  expect(bankController(profiles, state, [role])?.autoScene).toBeUndefined();
  expect(
    bankController(multi, { ...state, session: 'other' }, [role])?.page,
  ).toBe('02 · Rigs');
  expect(bankController(multi, { ...state, scenes: null }, [role])?.page).toBe(
    '02 · Rigs',
  );
  expect(bankController(multi, control(0))?.page).toBe('01 · Rigs');
  const custom = [{ ...multi[0]!, chocolate: false, scenes: 1, page_size: 3 }];
  expect(bankController(custom, state, [role])?.autoScene).toBe(
    'P6 again → Rigs',
  );
  expect(bankController(custom, state, [role])?.scenes).toEqual([
    'P5 · Clean',
    'P6 · Blues',
  ]);
});
