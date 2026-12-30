// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  Lv2Plugin,
  Preset,
  PresetBlock,
  RigAudioState,
  RigDocument,
} from '../../api';
import { buildFactoryRecipe } from '../../factoryRecipes';
import factoryPlugins from '../../fixtures/factory-lv2.json';
import { routeSpot } from '../../rigChain';
import { lv2Effect, type NativeDraft, sceneRig } from '../../rigDraft';
import {
  buildRoute,
  buildSceneRoute,
  insertInSceneMixRoute,
  readRoute,
  routeInsertAt,
  routeSplitAt,
} from '../../rigRoute';
import { addSceneEffect } from '../../sceneEdit';
import { readScenes } from '../../sceneFormat';
import { songbookRecipes } from '../../songbookRecipes';
import { mixedRigViewModel } from './mixedRigViewModel';
import { RigChainSurface } from './RigChainSurface';
import type { FocusView } from './useFocusView';
import type { RigViewProps } from './useMixedRigSession';

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.display;
});

const audio = (index: number, symbol: string, input: boolean) => ({
  index,
  symbol,
  audio: true,
  control: false,
  atom: false,
  input,
  output: !input,
  integer: false,
  toggled: false,
  logarithmic: false,
  latency: false,
  minimum: null,
  maximum: null,
  default: null,
});
const plugin: Lv2Plugin = {
  name: 'Echo',
  uri: 'urn:example:echo',
  unsupported: null,
  ports: [
    audio(0, 'in_l', true),
    audio(1, 'out_l', false),
    audio(2, 'in_r', true),
    audio(3, 'out_r', false),
  ],
};
const fx = (id: string) => ({ ...lv2Effect(plugin), id, name: id });
const revision = 'r'.repeat(64);
const doc = (manifest_json: string) =>
  ({ revision, manifest: JSON.parse(manifest_json) }) as RigDocument;

const serial = () =>
  doc(
    buildRoute('p', 'Serial', [fx('comp'), fx('drive')], 'prof').manifest_json,
  );
const parallel = () =>
  doc(
    buildRoute(
      'p',
      'Parallel',
      routeSplitAt(
        [fx('verb')],
        { split: null, path: 0, index: 0 },
        fx('pitch'),
      ),
      'prof',
    ).manifest_json,
  );
const preset = { sha256: 'a'.repeat(64), name: 'Tone', size_bytes: 1 };
const tone = (id: string): NativeDraft => ({
  id,
  kind: 'native',
  name: id,
  preset: preset as Preset,
  source: { kind: 'original', preset: preset.sha256 },
});
/** Scene lanes with Comp ahead of them and an echo after the lead's tone. */
function scenes() {
  const base = doc(
    sceneRig(
      '68448a6d-0168-4fc8-b337-c12959165271',
      'Scenes',
      [tone('clean'), tone('lead')],
      'tone3000-plugin:' + 'a'.repeat(40),
    ).manifest_json,
  );
  const echo = doc(addSceneEffect(base, 'lead', fx('echo')).manifest_json);
  const route = routeInsertAt(
    readRoute(echo, [plugin], {}),
    { split: null, path: 0, index: 0 },
    fx('comp'),
  );
  return doc(buildSceneRoute(echo, route).manifest_json);
}
/** Two amps feeding one cab, with no input or output nodes. */
function graph() {
  const document = serial();
  document.manifest.oxidal!.graph = {
    nodes: ['amp-a', 'amp-b', 'cab'].map((id) => ({
      id,
      kind: 'lv2',
      instance: id,
      audioInputs: 2,
      audioOutputs: 2,
    })),
    edges: ['amp-a', 'amp-b'].map((id) => ({
      from: { node: id, port: 0 },
      to: { node: 'cab', port: 0 },
    })),
  } as NonNullable<RigDocument['manifest']['oxidal']>['graph'];
  return document;
}

function show(
  matching: RigDocument,
  phase: RigAudioState['phase'] = 'running',
  protect = false,
  control: Record<string, unknown> = {},
  fileBlocks?: ReadonlyMap<string, PresetBlock[]>,
  focus?: FocusView,
) {
  const state = {
    phase,
    configured: { revision, stream: { input: { sample_rate: 48000 } } },
    control: { controls: [], eq: [], slots: [], ...control },
  } as unknown as RigAudioState;
  const vm = mixedRigViewModel({
    state,
    connected: true,
    matching,
    revision,
    selection: { revision, node: '' },
    nativeSelection: null,
    busy: false,
    eqBusy: false,
    readError: '',
    edit: null,
    saveOpening: null,
    sceneDraft: null,
    sceneUpdates: null,
    gears: {},
    narrow: false,
    switching: false,
    protect,
    fileBlocks,
  });
  const rig = {
    canvasChoice: null,
    edit: null,
    editing: false,
    picker: null,
    switching: false,
    command: vi.fn(),
    deleteBlock: vi.fn(),
    dropBlock: vi.fn(),
    selectLaneTile: vi.fn(),
    setCanvasChoice: vi.fn(),
    setLaneSlot: vi.fn(),
    setRoutingSplit: vi.fn(),
    shift: vi.fn(),
    shiftPath: vi.fn(),
  };
  render(
    <RigChainSurface
      rig={rig as unknown as RigViewProps['rig']}
      vm={vm as RigViewProps['vm']}
      focus={focus}
    />,
  );
  return {
    rig,
    vm,
    chain: screen.getByRole('group', { name: 'Signal chain' }),
  };
}
const blocks = (chain: HTMLElement) =>
  [...chain.querySelectorAll('[data-node]')].map(
    (el) => (el as HTMLElement).dataset.node,
  );

it('inserts after GxRat in the shipped Fuzz Hook topology without rewriting its scenes', () => {
  const recipe = songbookRecipes.find(({ id }) => id === 'E00-03')!;
  const sha256 = 'a'.repeat(64);
  const fuzzHook = doc(
    buildFactoryRecipe(
      recipe,
      factoryPlugins as Lv2Plugin[],
      {
        'plexi-crunch': {
          preset: { sha256, name: 'Plexi', size_bytes: 1 } as Preset,
          source: { kind: 'original', preset: sha256 },
        },
      },
      'tone3000-plugin:' + 'a'.repeat(40),
    ).manifest_json,
  );
  const { chain, rig, vm } = show(fuzzHook);
  const before = fuzzHook.manifest.oxidal!;
  const rat = before.lv2.find((block) =>
    block.pluginUri.includes('gx_aclipper'),
  )!.id;
  const spot = routeSpot(vm.fullRoute, rat)!;
  const owner = spot.owners.at(-1)!;
  const at = { split: owner.split, path: owner.path, index: spot.index + 1 };
  fireEvent.click(
    within(chain).getByRole('button', {
      name: `Add or split on path ${at.path + 1} at position ${at.index + 1}`,
    }),
  );
  expect(rig.setCanvasChoice).toHaveBeenCalledWith({ kind: 'gap', at });
  const added = fx('added-echo');
  const activeScene = 'scene-3';
  for (const parallel of [false, true]) {
    const edited = doc(
      insertInSceneMixRoute(
        fuzzHook,
        at,
        added,
        parallel,
        {},
        fuzzHook.manifest.name,
        'profile',
        activeScene,
      ).manifest_json,
    );
    const after = edited.manifest.oxidal!;
    expect(readScenes(edited.manifest)).toEqual({
      ...readScenes(fuzzHook.manifest),
      initial_scene: activeScene,
    });
    expect(after.graph.nodes).toEqual(
      expect.arrayContaining(before.graph.nodes),
    );
    expect(after.lv2).toEqual(expect.arrayContaining(before.lv2));
    const ratOutput = after.graph.edges.find(
      (edge) => edge.from.node === `${rat}-stereo` && edge.from.port === 0,
    );
    expect(ratOutput?.to.node).toMatch(
      parallel ? /^split-.*-left$/ : /^added-echo$/,
    );
    expect(
      after.graph.edges.some(
        (edge) =>
          edge.to.node === 'scene-return-0' &&
          edge.to.port === at.path &&
          (parallel
            ? edge.from.node.startsWith('merge-')
            : edge.from.node === added.id),
      ),
    ).toBe(true);
  }
});

it('draws a straight chain with a + in every gap', () => {
  const { chain } = show(serial());
  expect(blocks(chain)).toEqual(['comp', 'drive']);
  expect(
    within(chain).getAllByRole('button', { name: /^Add or split at/ }),
  ).toHaveLength(3);
  expect(
    screen.queryByRole('region', { name: 'Mixed signal chain' }),
  ).toBeNull();
});

it('offers no + and no moves while Protect is on, but keeps the blocks', () => {
  const { chain, vm } = show(serial(), 'running', true);
  expect(blocks(chain)).toEqual(['comp', 'drive']);
  expect(
    within(chain).queryAllByRole('button', { name: /^Add or split/ }),
  ).toHaveLength(0);
  expect(vm.controlsHeld).toBe(true);
});

it.each(['stopped', 'failed'] as const)(
  'keeps the chain editable while audio is %s, as a draft',
  (phase) => {
    const { chain, vm } = show(serial(), phase);
    expect(vm.running).toBe(false);
    expect(vm.draft).toBe(true);
    expect(vm.structureDisabled).toBe(false);
    expect(
      within(chain).getAllByRole('button', { name: /^Add or split/ }).length,
    ).toBeGreaterThan(0);
  },
);

it.each(['starting', 'stopping', 'unavailable'] as const)(
  'offers no chain edits while audio is %s',
  (phase) => {
    const { chain, vm } = show(serial(), phase);
    expect(vm.draft).toBe(false);
    expect(vm.structureDisabled).toBe(true);
    expect(
      within(chain).queryAllByRole('button', { name: /^Add or split/ }),
    ).toHaveLength(0);
  },
);

it('offers no chain edits to a stopped rig while Protect is on', () => {
  const { chain } = show(serial(), 'stopped', true);
  expect(
    within(chain).queryAllByRole('button', { name: /^Add or split/ }),
  ).toHaveLength(0);
});

it('keeps stopped-audio guidance out of the canvas header', () => {
  show(serial(), 'stopped');
  expect(
    screen.queryByText('Resume audio to hear this chain and edit its blocks.'),
  ).not.toBeInTheDocument();
});

it('draws a split as paths, with its levels in the split row', () => {
  const { chain, rig } = show(parallel());
  const split = within(chain).getByRole('group', { name: 'Split · 2 paths' });
  expect(within(split).getByText('Path 1 · 0.0 dB · Centre')).toBeVisible();
  fireEvent.click(
    screen.getByRole('button', { name: 'Split 1 · 2 paths: path levels' }),
  );
  expect(rig.setRoutingSplit).toHaveBeenCalledTimes(1);
});

it('draws scene lanes with an effect ahead of them, a + ahead of the scenes and none ahead of a tone', () => {
  const { chain, rig, vm } = show(scenes());
  expect(vm.editable).toBe(true);
  expect(blocks(chain)).toEqual(['comp', 'clean', 'lead', 'echo']);
  expect(
    within(chain).getByRole('group', { name: 'Scene lanes' }),
  ).toBeVisible();
  // Ahead of Comp, and between Comp and the scenes.
  fireEvent.click(
    within(chain).getByRole('button', { name: 'Add or split at position 2' }),
  );
  expect(rig.setCanvasChoice).toHaveBeenCalledWith({
    kind: 'gap',
    at: { split: null, path: 0, index: 1 },
  });
  expect(
    within(chain).getByRole('button', { name: 'Add or split at position 1' }),
  ).toBeVisible();
  expect(
    within(chain).queryByRole('button', {
      name: 'Add or split on scene 1 at position 1',
    }),
  ).toBeNull();
  expect(
    within(chain).getByRole('button', {
      name: 'Add or split on scene 1 at position 2',
    }),
  ).toBeVisible();
  // The keyboard path for a drag: Alt+arrow moves Comp into the scenes.
  fireEvent.keyDown(
    within(chain).getByRole('button', {
      name: /^comp (?:pedal|lv2|time|Delay · Reverb)$/i,
    }),
    {
      key: 'ArrowRight',
      altKey: true,
    },
  );
  expect(rig.shift).toHaveBeenCalledWith('comp', 1);
});

it('draws a graph the route editor cannot read through the same renderer, read only', () => {
  const { chain, rig, vm } = show(graph());
  expect(vm.editable).toBe(false);
  expect(blocks(chain)).toEqual(['amp-a', 'amp-b', 'cab']);
  const split = within(chain).getByRole('group', { name: 'Split · 2 paths' });
  // Folded paths have no known levels.
  expect(within(split).getByText('Path 1')).toBeVisible();
  expect(
    within(chain).queryByRole('button', { name: /^Add or split/ }),
  ).toBeNull();
  expect(screen.getByText(/cannot be rearranged/)).toBeVisible();
  fireEvent.click(chain.querySelector('[data-node="amp-a"] button')!);
  expect(rig.selectLaneTile).toHaveBeenCalledWith('amp-a::');
});

it('lists an editable chain on E-paper and keeps buttons for every step', () => {
  document.documentElement.dataset.display = 'epaper';
  const { chain } = show(scenes());
  const list = within(chain).getByRole('list', { name: 'Chain as a list' });
  expect(list.textContent).toMatch(/comp.*Scenes.*clean.*lead.*echo/);
  expect(
    within(list).getByRole('button', { name: /Add effect at the end/ }),
  ).toBeEnabled();
});

it('carries the engine load state of each native block onto its tile', () => {
  const layout = (blocks: object[]) => ({
    node: 'clean',
    status: { layout: { stereo: false, left: blocks, right: [] } },
  });
  const { vm } = show(scenes(), 'running', false, {
    authoring: [
      layout([
        { id: 'one', insert: false, load: 'loading' },
        { id: 'two', insert: false, load: 'failed' },
        { id: 'three', insert: false, load: 'ready' },
        { id: 'four', insert: false },
      ]),
    ],
  });
  // The lane ends with the + tile for adding a block.
  const tiles = vm.sceneLanes[0]!.blocks.slice(0, 4);
  expect(tiles.map((b) => b.load)).toEqual([
    'loading',
    'failed',
    undefined,
    undefined,
  ]);
  expect(tiles[1]!.loadReason).toMatch(/could not load its model/);
  expect(tiles[0]!.loadReason).toBeUndefined();
});

it('shows every capture of a bypassed full rig as off, and names its switch', () => {
  const rig = (bypass: number, capture = 1) => {
    cleanup();
    const { vm } = show(scenes(), 'running', false, {
      authoring: [
        {
          node: 'clean',
          status: {
            layout: {
              stereo: false,
              left: [{ id: 'one', insert: false, load: 'ready' }],
              right: [],
            },
          },
        },
      ],
      controls: [
        {
          target: {
            kind: 'native',
            node: 'clean',
            parameter: 'block:one:enabled',
          },
          label: 'Plexi · left · enabled',
          value: capture,
        },
        {
          target: { kind: 'bypass', node: 'clean' },
          label: 'Bypass',
          value: bypass,
        },
      ],
    });
    return {
      on: vm.sceneLanes[0]!.blocks[0]!.on,
      power: vm.nativeSwitch('clean', 'one')?.target.kind,
    };
  };
  expect(rig(0)).toEqual({ on: true, power: 'native' });
  expect(rig(1)).toEqual({ on: false, power: 'bypass' });
  expect(rig(0, 0)).toEqual({ on: false, power: 'native' });
});

describe('a chain drawn from the saved file', () => {
  const sha = 'a'.repeat(64);
  const saved = new Map<string, PresetBlock[]>([
    [
      sha,
      [
        { id: 'one', lane: 'left', kind: 'nam', title: 'Plexi', gear: 'amp' },
        { id: 'two', lane: 'left', kind: 'ir', title: 'Cab 4x12', gear: 'cab' },
      ],
    ],
  ]);
  const tiles = (vm: ReturnType<typeof show>['vm']) =>
    vm.sceneLanes[0]!.blocks.slice(0, 2);

  it('draws the saved blocks under the ids the engine will use, tagged Loading while audio starts', () => {
    const { vm } = show(scenes(), 'starting', false, {}, saved);
    expect(tiles(vm).map((b) => b.id)).toEqual(['clean::one', 'clean::two']);
    expect(tiles(vm).map((b) => b.label)).toEqual(['Plexi', 'Cab 4x12']);
    expect(tiles(vm).map((b) => b.load)).toEqual(['loading', 'loading']);
  });

  it('draws them plain while audio is stopped, so the chain never waits for the engine', () => {
    const { vm } = show(scenes(), 'stopped', false, {}, saved);
    expect(tiles(vm).map((b) => b.id)).toEqual(['clean::one', 'clean::two']);
    expect(tiles(vm).map((b) => b.load)).toEqual([undefined, undefined]);
  });

  it.each(['amp', 'cab'] as const)(
    'keeps the live %s label when a split stage shares the whole preset file',
    (role) => {
      const rig = scenes();
      const instance = rig.manifest.oxidal!.graph.nodes.find(
        (n) => n.id === 'clean',
      )!.instance;
      rig.manifest.tone3000.instances.find(
        (i) => i.id === instance,
      )!.processingRole = role;
      const { vm } = show(
        rig,
        'running',
        false,
        {
          controls: [
            {
              target: {
                kind: 'native',
                node: 'clean',
                parameter: 'block:one:enabled',
              },
              label: 'Audition fixture · left · enabled',
              value: 1,
            },
          ],
        },
        saved,
      );
      expect(vm.chainBlocks.find((b) => b.id === 'clean')?.label).toBe(
        role === 'amp' ? 'Amp · Audition fixture' : 'Cab · Audition fixture',
      );
      expect(vm.chainBlocks.some((b) => b.id.startsWith('clean::'))).toBe(
        false,
      );
    },
  );

  it('gives way to the engine layout as soon as it reports', () => {
    const { vm } = show(
      scenes(),
      'running',
      false,
      {
        authoring: [
          {
            node: 'clean',
            status: {
              layout: {
                stereo: false,
                left: [{ id: 'one', insert: false, load: 'ready' }],
                right: [],
              },
            },
          },
        ],
      },
      saved,
    );
    expect(vm.sceneLanes[0]!.blocks[0]!.id).toBe('clean::one');
    expect(vm.sceneLanes[0]!.blocks[0]!.load).toBeUndefined();
    // The file's second block is gone: the engine's list is the one drawn.
    expect(vm.sceneLanes[0]!.blocks[1]!.id).not.toBe('clean::two');
  });
});

describe('the hover bar on the Focus map', () => {
  const focus = {
    phone: false,
    offsets: {},
    position: 'bottom',
    tab: null,
    pins: [],
    show: vi.fn(),
    arrange: vi.fn(),
    select: vi.fn(),
    toneFor: () => undefined,
  } as unknown as FocusView;
  const control = {
    session: 'live',
    revision: 4,
    controls: [
      {
        target: { kind: 'bypass', node: 'comp' },
        label: 'Bypass',
        value: 0,
        minimum: 0,
        maximum: 1,
      },
    ],
  };

  it('switches a block with its confirmed control and deletes it by name', () => {
    const { rig } = show(serial(), 'running', false, control, undefined, focus);
    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    fireEvent.click(screen.getByRole('button', { name: /^Bypass comp$/i }));
    expect(rig.command).toHaveBeenCalledWith({
      kind: 'control',
      command: {
        session: 'live',
        expected_revision: 4,
        target: { kind: 'bypass', node: 'comp' },
        value: 1,
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Delete comp$/i }));
    expect(rig.deleteBlock).toHaveBeenCalledWith('comp', expect.any(String));
  });

  it('shows an amp switched off in its own panel as off, and turns it on again', () => {
    const own = {
      kind: 'native',
      node: 'amp',
      parameter: 'block:one:enabled',
    };
    const off = {
      ...control,
      controls: [
        {
          ...control.controls[0]!,
          target: { kind: 'bypass', node: 'amp' },
        },
        { ...control.controls[0]!, target: own, label: 'Plexi · enabled' },
      ],
    };
    const { rig } = show(
      doc(buildRoute('p', 'Amp', [tone('amp')], 'prof').manifest_json),
      'running',
      false,
      off,
      undefined,
      focus,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    fireEvent.click(screen.getByRole('button', { name: /^Turn on /i }));
    expect(rig.command).toHaveBeenCalledWith({
      kind: 'control',
      command: {
        session: 'live',
        expected_revision: 4,
        target: own,
        value: 1,
      },
    });
  });

  it('has nothing to press while the preset is protected', () => {
    show(serial(), 'running', true, control, undefined, focus);
    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Bypass / })).toBeNull();
  });

  it('stays off the Classic map', () => {
    show(serial(), 'running', false, control);
    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull();
  });
});
