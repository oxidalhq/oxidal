// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type {
  Lv2Plugin,
  MidiMap,
  Preset,
  RigAudioAction,
  RigControl,
  RigDocument,
} from '../src/api';
import type { RigPublish } from '../src/generated/contract';
import { routeSpot } from '../src/rigChain';
import { lv2Effect, sceneRig } from '../src/rigDraft';
import { buildRoute, sceneMixRoute } from '../src/rigRoute';
import {
  readScenes,
  scenesKey as savedScenesKey,
  writeScenes,
} from '../src/sceneFormat';
import {
  chooseBoard,
  minePresetAction,
  openCapsule,
  selectWorkspaceSection,
  useClassicNavigation,
  useTreeChain,
} from './display';

/**
 * Set list, Duplicate and scene management against the real daemon: Duplicate leaves "Name copy" outside the set list and opens it
 * stopped, the starter set list adds every sound (waiting ones included), and the scene menu reorders with MIDI bindings following
 * the scene, refuses to delete the last scene and shows what
 * Copy to preset… skips before copying. Rig audio is a transport
 * fixture; publishing, the library catalog and the MIDI map are real.
 */
type Scene = { id: string; name: string; value: number };
function manifest(
  name: string,
  scenes: Scene[],
  {
    id = randomUUID(),
    origin = 'mine',
    gain = 'scene-gain',
  }: { id?: string; origin?: string; gain?: string } = {},
) {
  return {
    format: 'oxidal.preset',
    formatVersion: 1,
    id,
    name,
    tone3000: { instances: [] },
    oxidal: {
      graph: {
        nodes: [
          { id: 'in', kind: 'input', audioInputs: 0, audioOutputs: 1 },
          {
            id: gain,
            kind: 'gain',
            audioInputs: 1,
            audioOutputs: 1,
            inputGains: [scenes[0]!.value],
          },
          { id: 'out', kind: 'output', audioInputs: 1, audioOutputs: 0 },
        ],
        edges: [
          { from: { node: 'in', port: 0 }, to: { node: gain, port: 0 } },
          { from: { node: gain, port: 0 }, to: { node: 'out', port: 0 } },
        ],
      },
      lv2: [],
      recall: { tails: 'cut' },
    },
    resources: [],
    extensions: {
      'urn:oxidal:gain:1': {},
      'urn:oxidal:authoring': { origin },
      'urn:oxidal:scenes:1': {
        fade_ms: 10,
        scenes: scenes.map((s) => ({
          id: s.id,
          name: s.name,
          gains: [{ node: gain, port: 0, value: s.value }],
        })),
      },
    },
    requiredExtensions: ['urn:oxidal:gain:1', 'urn:oxidal:scenes:1'],
  };
}
async function publish(
  request: APIRequestContext,
  document: object,
  resources: RigPublish['resources'] = {},
): Promise<string> {
  const response = await request.post('/api/v1/presets/rigs', {
    data: { manifest_json: JSON.stringify(document), resources },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()).revision;
}
type Item = {
  kind: string;
  id: string;
  name: string;
  origin: string;
  in_set_list?: boolean;
};
/**
 * A scene's own menu: its ⋯ on a wide screen; a phone shows the ⋯ only on
 * the playing tab, so the menu opens by holding (here, right-clicking) the tab.
 */
async function sceneMenu(page: Page, name: string) {
  const tab = page.getByRole('button', {
    name: new RegExp(`^Scene \\d+: ${name}$`),
  });
  await expect(tab).toBeVisible();
  const more = page.getByRole('button', { name: `More for scene ${name}` });
  if (await more.isVisible()) await more.click();
  // Held at its start, clear of the playing tab's own ⋯.
  else await tab.click({ button: 'right', position: { x: 6, y: 10 } });
}

/** Edit scenes is behind the scene row's ⋯ (C2). */
async function openEditScenes(page: Page) {
  await page
    .getByRole('button', { name: 'Scene options', exact: true })
    .click();
  await page.getByRole('button', { name: 'Edit scenes', exact: true }).click();
}

async function catalog(request: APIRequestContext) {
  return (await (await request.get('/api/v1/presets/catalog')).json()) as {
    revision: string;
    items: Item[];
  };
}
async function edit(
  request: APIRequestContext,
  id: string,
  action: Record<string, unknown>,
) {
  const current = await catalog(request);
  const response = await request.post('/api/v1/presets/catalog', {
    data: {
      expected_revision: current.revision,
      entry_kind: 'rig',
      id,
      action,
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
}
/** Delete what a journey published, so the shared unit's Mine stays short
 * for the paged journeys that run after this one. */
async function remove(request: APIRequestContext, ids: string[]) {
  for (const id of ids) {
    const preview = await request.get(
      `/api/v1/presets/removal?kind=rig&id=${id}`,
    );
    if (!preview.ok()) continue;
    const { token, blocked } = await preview.json();
    if (blocked) continue;
    await request.post('/api/v1/presets/removal', {
      data: {
        entry_kind: 'rig',
        id,
        expected_preview: token,
        delete_models: false,
      },
    });
  }
}
/** The current revision of each preset named here (saves replace revisions). */
async function current(request: APIRequestContext, names: string[]) {
  return (await catalog(request)).items
    .filter(
      (i) =>
        names.includes(i.name) && !(i as { superseded?: boolean }).superseded,
    )
    .map((i) => i.id);
}
const members = async (request: APIRequestContext) =>
  (await catalog(request)).items.filter((i) => i.in_set_list).map((i) => i.id);
/** Audio commands the page sends, which these journeys must not need. */
function audioWrites(page: Page) {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      /\/api\/v1\/(audio|rig-audio|graph-audio)$/.test(
        new URL(request.url()).pathname,
      )
    )
      writes.push(request.url());
  });
  return writes;
}

test('library sections: Duplicate makes "Name copy" in Mine outside the set list and opens it stopped', async ({
  page,
  request,
}, info) => {
  // Publishing, duplicating and cleaning up are real daemon writes.
  test.slow();
  const name = `Dup ${info.project.name} ${Date.now()}`;
  const source = await publish(
    request,
    manifest(name, [
      { id: 'clean', name: 'Clean', value: 1 },
      { id: 'lead', name: 'Lead', value: 0.5 },
    ]),
  );
  const writes = audioWrites(page);
  try {
    await page.goto('/#library/mine');
    await page.getByRole('searchbox', { name: 'Search presets' }).fill(name);
    // Mine is paged: on a unit that ran many journeys the row can be later.
    const row = page.getByRole('button', {
      name: `Favourite ${name}`,
      exact: true,
    });
    // Disabled while a page loads, gone after the last page.
    const more = page.getByRole('button', {
      name: 'Load more',
      exact: true,
      disabled: false,
    });
    while ((await row.count()) === 0) {
      await expect(row.or(more).first()).toBeVisible();
      if ((await row.count()) === 0) await more.click();
    }
    await minePresetAction(page, name, 'Duplicate');
    // Opened stopped: the editor that never changes audio.
    const editor = page.getByRole('dialog', { name: 'Edit without playing' });
    await expect(editor.getByLabel('Name')).toHaveValue(`${name} copy`);
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await expect(
      page.getByText(`"${name} copy" is in Mine. It is not in the set list.`),
    ).toBeVisible();
    const items = (await catalog(request)).items;
    const copy = items.find((i) => i.name === `${name} copy`)!;
    expect(copy).toMatchObject({ kind: 'rig', origin: 'mine' });
    expect(copy.in_set_list).toBe(false);
    expect(items.find((i) => i.id === source)!.in_set_list).toBe(true);
    // Scenes came with it.
    const document = await (
      await request.get(`/api/v1/presets/rigs/${copy.id}`)
    ).json();
    expect(
      (
        document.manifest.extensions['urn:oxidal:scenes:2'] ??
        document.manifest.extensions['urn:oxidal:scenes:1']
      ).scenes.map((s: { name: string }) => s.name),
    ).toEqual(['Clean', 'Lead']);
    await selectWorkspaceSection(page, 'Library', 'Set list');
    await page.getByRole('button', { name: 'Add presets' }).first().click();
    const picker = page.getByRole('dialog', { name: 'Add to Set list' });
    await picker
      .getByRole('searchbox', { name: 'Find a preset' })
      .fill(copy.name);
    await picker
      .getByRole('checkbox', { name: copy.name, exact: true })
      .click();
    await picker.getByRole('button', { name: 'Add 1 to the set' }).click();
    await expect(picker).toHaveCount(0);
    expect(await members(request)).toContain(copy.id);
    expect(writes).toEqual([]);
  } finally {
    await remove(request, await current(request, [name, `${name} copy`]));
  }
});

/** The starter Oxidal sounds as read-only examples, in starter order. */
const STARTER = [
  'Two Rooms',
  'Pocket Wire',
  'Dust Road',
  'Offbeat',
  'Ducked Lead',
  'Slow Weather',
  'Reed Circuit',
  'Low Lantern',
  'Broken Radio',
];
async function installStarter(request: APIRequestContext) {
  const ids: string[] = [];
  for (const name of STARTER) {
    const hex = createHash('sha256')
      .update(`e2e-starter:${name}`)
      .digest('hex');
    const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
    ids.push(
      await publish(
        request,
        manifest(name, [{ id: 'bed', name: 'Bed', value: 1 }], {
          id,
          origin: 'oxidal_example',
        }),
      ),
    );
  }
  return ids;
}

test('library sections: Add the starter set list adds every sound, waiting ones included', async ({
  page,
  request,
}, info) => {
  await useClassicNavigation(page);
  test.slow();
  const starter = await installStarter(request);
  // Start from a set list that holds entries but none of the starter.
  for (const id of starter)
    if ((await members(request)).includes(id))
      await edit(request, id, { kind: 'set_list', member: false });
  const existing = await publish(
    request,
    manifest(`Existing ${info.project.name} ${Date.now()}`, [
      { id: 'clean', name: 'Clean', value: 1 },
    ]),
  );
  const before = await members(request);
  expect(before.length).toBeGreaterThan(0);
  const waiting = async () =>
    (await (await request.get('/api/v1/presets/set-list')).json()).waiting?.map(
      (w: { sound: string }) => w.sound,
    ) ?? [];
  try {
    await page.goto('/#library/setlist');
    const list = page.getByRole('region', { name: 'Set list', exact: true });
    await list.getByRole('button', { name: 'More set list actions' }).click();
    await page
      .getByRole('menuitem', { name: 'Add the starter set list' })
      .click();
    await expect(
      list.getByRole('status').filter({ hasText: 'Starter set list added' }),
    ).toContainText(
      `Starter set list added: 16 sounds after your ${before.length} existing entries. Nothing was replaced.`,
    );
    const after = await members(request);
    expect(after.slice(0, before.length)).toEqual(before);
    // The starter sounds this unit has are in the play order; the rest wait.
    const sounds = await waiting();
    expect(sounds.length + (after.length - before.length)).toBe(16);
    expect(sounds.length).toBeGreaterThan(0);
    // A waiting row says what it needs and cannot be played.
    const row = list.locator('[data-waiting]').first();
    await expect(row).toContainText(/Needs|Getting ready/);
    await expect(row.getByRole('button', { name: /^Play/ })).toHaveCount(0);
    // Adding again replaces nothing and adds nothing.
    await list.getByRole('button', { name: 'More set list actions' }).click();
    await page
      .getByRole('menuitem', { name: 'Add the starter set list' })
      .click();
    await expect(
      list.getByRole('status').filter({ hasText: 'already in your set list' }),
    ).toHaveText('The starter set list is already in your set list.');
    expect(await members(request)).toEqual(after);
    expect(await waiting()).toEqual(sounds);
  } finally {
    // Leave the shared unit's set list and Mine as other journeys expect them.
    for (const sound of await waiting())
      await edit(request, '', { kind: 'drop_waiting', sound });
    await remove(request, [existing, ...starter]);
  }
});

/** A running rig transport fixture that follows Stop and Start of real revisions. */
async function mockRig(
  page: Page,
  request: APIRequestContext,
  revision: string,
  controls: RigControl[] = [],
  bank: { revision: string; name: string }[] = [],
) {
  const baseline = await (await request.get('/api/v1/rig-audio')).json();
  const input = {
    endpoint: 'default',
    direction: 'capture',
    sample_rate: 48000,
    channels: 2,
    format: 's16',
    period_frames: 128,
    periods: 3,
  };
  function branchStates(
    layout: {
      branches?: {
        id: string;
        name: string;
        gains: { node: string; port: number; value: number }[];
      }[];
      scenes: {
        id: string;
        controls?: { node: string; symbol: string; value: number }[];
        gains: { node: string; port: number; value: number }[];
      }[];
    },
    sceneId: string,
  ) {
    const gains = layout.scenes.find((scene) => scene.id === sceneId)?.gains;
    return layout.branches?.map(({ id, name, gains: expected }) => ({
      id,
      name,
      enabled: expected.some(({ node, port }) =>
        gains?.some(
          (gain) =>
            gain.node === node && gain.port === port && gain.value !== 0,
        ),
      ),
      partial: false,
    }));
  }
  const wetGroup = (enabled: boolean) => ({
    id: 'wet',
    name: 'Wet',
    nodes: ['echo'],
    enabled,
    partial: false,
  });
  const running = async (rev: string) => {
    const document = await (
      await request.get(`/api/v1/presets/rigs/${rev}`)
    ).json();
    const scenes = readScenes<
      Parameters<typeof branchStates>[0] & { initial_scene?: string }
    >(document.manifest);
    const scene = scenes?.initial_scene ?? scenes?.scenes[0]?.id;
    return {
      ...baseline,
      phase: 'running',
      device_owned: true,
      configured: {
        revision: rev,
        stream: {
          input,
          output: { ...input, direction: 'playback' },
          input_map: [0, 1],
          output_map: [0, 1],
        },
      },
      control: {
        prepared: bank
          .filter((e) => e.revision !== rev)
          .map((e) => ({ ...e, modified: false })),
        // The daemon's shared scene draft survives across browser tests.
        session: randomUUID(),
        revision: 1,
        source_revision: rev,
        modified: false,
        buffer_bytes: 1024,
        latency_frames: 0,
        controls,
        scenes,
        scene,
        branches: scenes && scene ? branchStates(scenes, scene) : undefined,
        stomp_scene: null as string | null,
        stomp_groups: undefined as
          { id: string; enabled: boolean; partial: boolean }[] | undefined,
      },
    };
  };
  let state = await running(revision);
  let testingWet = false;
  // These presets hold no effects; the unit's effect scan is not needed.
  await page.route('**/api/v1/plugins/lv2?*', (route) =>
    route.fulfill({ json: { sample_rate: 48000, plugins: [] } }),
  );
  await page.route('**/api/v1/rig-audio', async (route) => {
    if (route.request().method() === 'POST') {
      const action = route.request().postDataJSON().action;
      if (action.kind === 'stop')
        state = { ...state, phase: 'stopped', device_owned: false };
      else if (action.kind === 'start')
        state = await running(action.settings.revision);
      else if (
        action.kind === 'stomp_group' &&
        action.command.group === 'wet'
      ) {
        expect(action.command.session).toBe(state.control.session);
        expect(action.command.expected_revision).toBe(state.control.revision);
        testingWet = !testingWet;
        state = {
          ...state,
          control: {
            ...state.control,
            stomp_scene: state.control.scene,
            revision: state.control.revision + 1,
            stomp_groups: [wetGroup(testingWet)],
          },
        };
      } else if (action.kind === 'control') {
        expect(action.command.session).toBe(state.control.session);
        expect(action.command.expected_revision).toBe(state.control.revision);
        state = {
          ...state,
          control: {
            ...state.control,
            revision: state.control.revision + 1,
            modified: true,
            controls: state.control.controls.map((c: RigControl) =>
              JSON.stringify(c.target) === JSON.stringify(action.command.target)
                ? {
                    ...c,
                    value: action.command.value,
                    display: String(action.command.value) + ' ms',
                  }
                : c,
            ),
          },
        };
      } else if (action.kind === 'scene' && state.control.scenes) {
        testingWet = false;
        const layout: Parameters<typeof branchStates>[0] = state.control.scenes;
        const overrides = layout.scenes.find(
          (scene) => scene.id === action.command.scene,
        )?.controls;
        state = {
          ...state,
          control: {
            ...state.control,
            scene: action.command.scene,
            controls: state.control.controls.map((control: RigControl) => {
              const { target } = control;
              if (target.kind !== 'lv2') return control;
              const change = overrides?.find(
                (c) => c.node === target.node && c.symbol === target.symbol,
              );
              return change
                ? {
                    ...control,
                    value: change.value,
                    display: String(change.value),
                  }
                : control;
            }),
            branches: branchStates(state.control.scenes, action.command.scene),
            revision: state.control.revision + 1,
            ...(state.control.stomp_groups
              ? {
                  stomp_scene: action.command.scene,
                  stomp_groups: [wetGroup(false)],
                }
              : {}),
          },
        };
      }
    }
    await route.fulfill({ json: state });
  });
  return Object.assign(() => state.configured.revision as string, {
    restart: () => {
      state = { ...state, phase: 'starting', control: null };
    },
    connectController: (input: string) => {
      Object.assign(state.control, {
        midi: { connected: true, events: 0, input_ports: [input] },
      });
      return state.control.session;
    },
    changeCursor: () => {
      state.control = {
        ...state.control,
        revision: state.control.revision + 1,
      };
    },
    recall: async (next: string) => {
      state = await running(next);
    },
    requestPreset: (next: string) => {
      state = { ...state, configured: { ...state.configured, revision: next } };
    },
    addWetReadback: () => {
      state.control = {
        ...state.control,
        stomp_groups: [wetGroup(false)],
      };
    },
  });
}

test('Gapless Bank prepares the reviewed alternatives without sending a second Start', async ({
  page,
  request,
}) => {
  const scenes = [{ id: 'clean', name: 'Clean', value: 1 }];
  const active = await publish(request, manifest('Bank active', scenes));
  const other = await publish(request, manifest('Bank alternative', scenes));
  const revisions = [active, other];
  const group = [{ revision: active, name: 'Bank active' }];
  const playing = await mockRig(page, request, active, [], group);
  const actions: RigAudioAction[] = [];
  const runs: string[][] = [];
  let measured = false;
  await page.route('**/api/v1/calibration', async (route) => {
    if (route.request().method() === 'POST') {
      runs.push(route.request().postDataJSON().action.run_bank);
    } else {
      measured = true;
    }
    const done = measured ? revisions.length : 0;
    await route.fulfill({
      json: {
        progress: {
          running: !measured,
          total: revisions.length,
          done,
          measured: done,
        },
        entries: measured
          ? revisions.map((revision) => ({
              key: revision,
              name: revision,
              lufs: -22,
              offset_db: -2,
              verified_rig: { revision, scene: 'clean', opening: true },
            }))
          : [],
      },
    });
  });
  await page.route('**/api/v1/presets/keep-ready', (route) =>
    route.fulfill({ json: { revisions } }),
  );
  await page.route('**/api/v1/rig-audio', async (route) => {
    if (route.request().method() === 'POST') {
      const action = route.request().postDataJSON().action;
      actions.push(action);
      if (action.kind === 'prepare_bank') {
        group.push({ revision: other, name: 'Bank alternative' });
        await playing.recall(active);
      }
    }
    await route.fallback();
  });
  try {
    await useClassicNavigation(page);
    await page.goto('/#library/gapless');
    const bank = page.getByRole('region', { name: 'Manage Gapless Bank' });
    const prepare = page.getByRole('button', {
      name: 'Prepare & restart audio…',
    });
    const dialog = page.getByRole('dialog');
    await expect(
      bank.getByText(/1 playing · 0 ready · 1 not loaded/),
    ).toBeVisible();
    await prepare.click();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(actions).toEqual([]);
    expect(runs).toEqual([]);
    await prepare.click();
    await expect(dialog.getByText('Bank alternative')).toBeVisible();
    await expect(
      dialog.getByText('Loads all 2 presets in this bank.'),
    ).toBeVisible();
    await expect(dialog.locator('p ul, p p')).toHaveCount(0);
    await expect(
      dialog.getByRole('checkbox', {
        name: 'Even out levels before restarting',
      }),
    ).toBeChecked();
    await dialog.getByRole('button', { name: 'Prepare & restart' }).click();
    await expect(
      bank.getByText(/Evening out bank levels · 0 of 2 scenes/),
    ).toBeVisible();
    await expect(
      bank.getByRole('button', { name: 'Load now without evening out' }),
    ).toBeVisible();
    expect(actions).toEqual([]);
    await expect(
      bank.getByText(/1 playing · 1 ready · 0 not loaded/),
    ).toBeVisible();
    expect(actions).toEqual([{ kind: 'prepare_bank', revisions: [other] }]);
    expect(runs).toEqual([revisions]);
    await bank.getByRole('button', { name: 'Even out bank…' }).click();
    await dialog
      .getByRole('button', { name: 'Even out bank', exact: true })
      .click();
    await expect(bank.getByText(/Bank levels checked/)).toBeVisible();
    expect(runs).toEqual([revisions, revisions]);
    expect(actions).toHaveLength(1);
    expect(playing()).toBe(active);
  } finally {
    await remove(request, revisions);
  }
});

test('Gapless Bank switches only ready rigs in Perform without stepping the set list', async ({
  page,
  request,
}) => {
  const endpoint = '/api/v1/transpose';
  const readShift = async () =>
    (await (await request.get(endpoint)).json()) as {
      revision: number;
      semitones: number;
      enabled: boolean;
      smooth_chords?: boolean;
      keep_tone?: boolean;
    };
  const initial = await readShift();
  const bank = [];
  const steps: string[] = [];
  const scenes = [
    { id: 'clean', name: 'Clean', value: 1 },
    { id: 'lead', name: 'Lead', value: 0.6 },
  ];
  for (const name of ['Blue bank', 'Green bank', 'Waiting bank']) {
    bank.push({
      name,
      revision: await publish(request, manifest(name, scenes)),
    });
  }
  const revisions = bank.map((e) => e.revision);
  const playing = await mockRig(
    page,
    request,
    revisions[0]!,
    [],
    bank.slice(0, 2),
  );
  await page.route('**/api/v1/presets/keep-ready', (route) =>
    route.fulfill({ json: { revisions } }),
  );
  await page.route('**/api/v1/presets/keep-ready/recall', async (route) => {
    const body = route.request().postDataJSON();
    expect(body).toEqual({
      id: revisions[1],
      revision: revisions[1],
      playing: revisions[0],
    });
    steps.push('bank');
    await playing.recall(body.revision);
    await route.fulfill({ status: 204 });
  });
  page.on('request', (r) => {
    if (
      r.method() === 'POST' &&
      /\/(midi\/navigate|rig-audio|set-list\/[^/]+\/recall)$/.test(r.url())
    )
      steps.push(r.url());
  });
  try {
    await useClassicNavigation(page);
    await page.goto('/#rig');
    await page
      .getByRole('button', { name: 'Perform view', exact: true })
      .click();
    const stage = page.getByRole('region', { name: 'Perform', exact: true });
    const shift = stage.getByRole('button', { name: /^Transpose / });
    await expect(shift).toHaveText('Transpose Off');
    await shift.click();
    const panel = page.getByRole('region', { name: 'Global transpose' });
    await panel
      .getByRole('button', { name: 'Transpose −1', exact: true })
      .click();
    await expect(shift).toHaveText('Transpose −1');
    const smooth = panel.getByRole('switch', { name: 'Smooth chords' });
    await smooth.click();
    await expect(smooth).toBeChecked();
    await panel.getByRole('switch', { name: 'Keep tone' }).click();
    await expect
      .poll(readShift)
      .toMatchObject({ semitones: -1, smooth_chords: true, keep_tone: true });
    await smooth.click();
    await expect(smooth).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    const pads = stage.getByRole('region', { name: 'Gapless Bank' });
    await expect(
      pads.getByRole('button', { name: /Waiting bank/ }),
    ).toBeDisabled();
    const next = pads.getByRole('button', { name: /Green bank/ });
    await next.click();
    await expect(next).toHaveAttribute('aria-pressed', 'true');
    await expect(
      stage.getByRole('heading', { name: 'Green bank' }),
    ).toBeVisible();
    await expect(pads.getByRole('button', { name: /Blue bank/ })).toBeEnabled();
    expect(steps).toEqual(['bank']);
    await expect(shift).toHaveText('Transpose −1');
    expect(await readShift()).toMatchObject({
      enabled: true,
      semitones: -1,
      keep_tone: true,
    });
    await page.getByRole('button', { name: 'Edit, back to Rig' }).click();
    await expect(page.getByTestId('active-preset')).toHaveText('Green bank');
  } finally {
    const restored = await request.post(endpoint, {
      data: { ...initial, revision: (await readShift()).revision },
    });
    await remove(request, revisions);
    expect(restored.ok()).toBe(true);
  }
});

test('mixed rig authoring: preset switches persist both gestures and release Freeze on cancellation', async ({
  page,
  request,
}) => {
  const doc = manifest('Custom stage switches', [
    { id: 'clean', name: 'Clean', value: 1 },
  ]);
  const echo = {
    id: 'echo',
    kind: 'lv2',
    audioInputs: 1,
    audioOutputs: 1,
    instance: 'echo-processor',
    bypassed: false,
  };
  doc.oxidal.graph.nodes.splice(1, 0, echo);
  doc.oxidal.graph.edges[0]!.to.node = 'echo';
  doc.oxidal.graph.edges.push({
    from: { node: 'echo', port: 0 },
    to: { node: 'scene-gain', port: 0 },
  });
  Object.assign(doc.oxidal, {
    lv2: [
      {
        id: 'echo-processor',
        pluginUri: 'urn:oxidal:plugin:echo#mono',
        controls: {},
        assets: [],
        requiredFeatures: [],
      },
    ],
  });
  const revision = await publish(request, doc);
  const path = '/api/v1/presets/switch-layout/rig/' + revision;
  const hold: RigControl = {
    target: { kind: 'lv2', node: 'echo', symbol: 'hold' },
    label: 'Hold',
    toggle: true,
    value: 0,
    display: 'Off',
    minimum: 0,
    maximum: 1,
    integer: true,
    logarithmic: false,
  };
  await mockRig(page, request, revision, [hold]);
  const presses: {
    pressed: boolean;
    gesture: string;
    session: string;
    performer: string;
  }[] = [];
  await page.route('**' + path + '/action', (route) => {
    presses.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  try {
    const initial = await (await request.get(path)).json();
    const assigned = await request.post(path, {
      data: {
        expected_revision: initial.revision,
        layout: {
          version: 1,
          switches: [
            {
              profile: 'four',
              position: 1,
              gesture: 'tap',
              action: { kind: 'tap_tempo', note: 'quarter' },
            },
          ],
        },
      },
    });
    expect(assigned.ok(), await assigned.text()).toBe(true);
    await useClassicNavigation(page);
    await page.goto('/#rig');
    await page.getByRole('button', { name: 'Perform view' }).click();
    await chooseBoard(page, 'Four switches');
    const edit = page.getByRole('button', { name: 'Edit preset switches' });
    const dialog = page.getByRole('dialog', { name: 'Edit preset switches' });
    await edit.click();
    await dialog.getByLabel('Tap note').selectOption('dotted_eighth');
    const latest = await (await request.get(path)).json();
    const other = await request.post(path, {
      data: {
        expected_revision: latest.revision,
        layout: {
          ...latest.layout,
          switches: [
            ...latest.layout.switches,
            {
              profile: 'ten',
              position: 1,
              gesture: 'tap',
              action: { kind: 'tap_tempo', note: 'triplet' },
            },
          ],
        },
      },
    });
    expect(other.ok(), await other.text()).toBe(true);
    await dialog.getByRole('button', { name: 'Save switch' }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByRole('button', { name: 'Reload saved layout' }).click();
    await expect(dialog.getByLabel('Tap note')).toHaveValue('quarter');
    await dialog.getByLabel('Tap note').selectOption('dotted_eighth');
    await dialog.getByRole('button', { name: 'Save switch' }).click();
    await expect(dialog).toBeHidden();
    const saved = await (await request.get(path)).json();
    expect(saved.layout.switches).toHaveLength(2);
    expect(
      saved.layout.switches.find(
        (a: { profile: string }) => a.profile === 'four',
      ),
    ).toMatchObject({ action: { note: 'dotted_eighth' } });
    await edit.click();
    await expect(dialog.getByLabel('Tap note')).toHaveValue('dotted_eighth');
    await dialog.getByLabel('Gesture').selectOption('hold');
    await dialog
      .getByRole('combobox', { name: 'Action', exact: true })
      .selectOption('freeze');
    await dialog.getByLabel('Freeze behavior').selectOption('gate');
    await dialog.getByRole('button', { name: 'Save switch' }).click();
    const pad = page.getByRole('button', {
      name: /^A Tap · Dotted eighth Hold · Freeze/,
    });
    await pad.click();
    await expect.poll(() => presses.length).toBe(1);
    await pad.dispatchEvent('pointerdown', { isPrimary: true, button: 0 });
    await expect.poll(() => presses.length).toBe(2);
    await pad.dispatchEvent('pointercancel');
    await expect.poll(() => presses.length).toBe(3);
    expect(presses.map((p) => [p.gesture, p.pressed])).toEqual([
      ['tap', true],
      ['hold', true],
      ['hold', false],
    ]);
    expect(presses[1]!.session).toBeTruthy();
    expect(presses[1]!.performer).toBe(presses[2]!.performer);
    let releasedSession = '';
    await page.route('**' + path + '/release', (route) => {
      releasedSession = route.request().postDataJSON().session;
      return route.fulfill({ json: { ok: true } });
    });
    await page.getByRole('button', { name: 'Release held switches' }).click();
    await expect(page.getByText('Held switches released.')).toBeVisible();
    expect(releasedSession).toBe(presses[1]!.session);
    const beforeReset = await (await request.get(path)).json();
    const reset = await request.post(path, {
      data: {
        expected_revision: beforeReset.revision,
        layout: { version: 1, switches: [] },
      },
    });
    expect(reset.ok(), await reset.text()).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('button', { name: /^A Clean/ })).toBeVisible();
  } finally {
    await remove(request, [revision]);
  }
});

test('mixed rig authoring: four- and ten-switch Stage follows confirmed scenes and Set list', async ({
  page,
  request,
}) => {
  const set = ['Friday rhythm', 'Ambient swell', 'Lead boost', 'Brown Crunch'];
  const scenes = [
    { id: 'clean', name: 'Clean', value: 1 },
    { id: 'crunch', name: 'Crunch', value: 0.8 },
    { id: 'lead', name: 'Lead', value: 0.6 },
    { id: 'space', name: 'Space', value: 0.5 },
  ];
  const first = manifest(set[0]!, scenes);
  const wetExtension = {
    'urn:oxidal:stomp-groups:1': {
      groups: [{ id: 'wet', name: 'Wet', nodes: ['echo'] }],
    },
  };
  Object.assign(first.extensions, wetExtension);
  first.requiredExtensions.push('urn:oxidal:stomp-groups:1');
  first.oxidal.graph.nodes.splice(1, 0, {
    id: 'echo',
    kind: 'lv2',
    audioInputs: 1,
    audioOutputs: 1,
    instance: 'echo',
    bypassed: true,
  } as never);
  first.oxidal.graph.edges = [
    { from: { node: 'in', port: 0 }, to: { node: 'echo', port: 0 } },
    { from: { node: 'echo', port: 0 }, to: { node: 'scene-gain', port: 0 } },
    { from: { node: 'scene-gain', port: 0 }, to: { node: 'out', port: 0 } },
  ];
  Object.assign(first.oxidal, {
    lv2: [
      {
        id: 'echo',
        pluginUri: 'urn:oxidal:plugin:echo#mono',
        controls: {},
        assets: [],
        requiredFeatures: [],
      },
    ],
  });
  const firstScene = first.extensions['urn:oxidal:scenes:1'];
  Object.assign(first.extensions, {
    'urn:oxidal:scenes:3': {
      ...firstScene,
      scenes: firstScene.scenes.map((item) => ({
        ...item,
        bypass: [{ node: 'echo', value: true }],
      })),
    },
  });
  delete (first.extensions as Record<string, unknown>)['urn:oxidal:scenes:1'];
  first.requiredExtensions[1] = 'urn:oxidal:scenes:3';
  const revisions = [await publish(request, first)];
  for (const name of set.slice(1))
    revisions.push(await publish(request, manifest(name, scenes)));
  const playing = await mockRig(page, request, revisions[0]!);
  playing.addWetReadback();
  const order = {
    revision: 'b'.repeat(64),
    entries: set.map((name, index) => ({
      name,
      content: revisions[index],
      entry: {
        id: randomUUID(),
        preset: { kind: 'rig', id: revisions[index] },
        settings: {},
      },
    })),
  };
  let index = 0;
  let steps = 0;
  let jumps = 0;
  await page.route('**/api/v1/midi/position', (route) =>
    route.fulfill({
      json: { index, length: set.length, occurrence: order.entries[index] },
    }),
  );
  await page.route('**/api/v1/midi/navigate', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ direction: 'next' });
    steps++;
    index++;
    await playing.recall(revisions[index]!);
    await route.fulfill({ status: 204 });
  });
  await page.route('**/api/v1/presets/set-list', (route) =>
    route.fulfill({ json: order }),
  );
  await page.route('**/api/v1/presets/set-list/*/recall', async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      expected_revision: order.revision,
    });
    expect(new URL(route.request().url()).pathname).toContain(
      order.entries[3]!.entry.id,
    );
    jumps++;
    index = 3;
    await playing.recall(revisions[index]!);
    await route.fulfill({ status: 204 });
  });
  try {
    await useClassicNavigation(page);
    await page.goto('/#rig');
    await page.getByRole('button', { name: 'Perform view' }).click();
    const stage = page.getByRole('region', { name: 'Perform' });
    await chooseBoard(page, 'Four switches');
    const board = stage.getByRole('group', {
      name: /Footswitches.*4 switches/,
    });
    await expect(board.getByRole('button')).toHaveCount(4);
    await stage.getByRole('button', { name: 'Wet · Off' }).click();
    await expect(
      stage.getByRole('button', { name: 'Wet · On' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await board.getByRole('button', { name: /^B Crunch/ }).click();
    await expect(
      stage.getByText('Scene · Crunch', { exact: true }),
    ).toBeVisible();
    await expect(
      stage.getByRole('button', { name: 'Wet · Off' }),
    ).toHaveAttribute('aria-pressed', 'false');
    await board.getByRole('button', { name: /^D Next/ }).click();
    await expect(
      stage.getByRole('heading', { name: 'Ambient swell' }),
    ).toBeVisible();
    expect(steps).toBe(1);
    // The set-list steps sit behind the capsule's ⋯ in Perform.
    await openCapsule(page);
    await page
      .getByRole('button', { name: 'Set list and songs', exact: true })
      .click();
    await page.getByRole('button', { name: /^Set list:/ }).click();
    const list = page.getByRole('dialog', { name: 'Set list' });
    await list.getByRole('button', { name: '4 · Brown Crunch' }).click();
    await expect(
      stage.getByRole('heading', { name: 'Brown Crunch' }),
    ).toBeVisible();
    expect(jumps).toBe(1);
    // Close the capsule's set-list ⋯ again.
    await page.keyboard.press('Escape');
    await chooseBoard(page, 'Ten switches');
    const ten = stage.getByRole('group', { name: /Footswitches.*10 switches/ });
    await expect(ten.getByRole('button')).toHaveCount(10);
    await ten.getByRole('button', { name: '3 Lead' }).click();
    await expect(
      stage.getByText('Scene · Lead', { exact: true }),
    ).toBeVisible();
    await expect(ten.getByRole('button', { name: 'C —' })).toBeDisabled();
    const viewport = page.viewportSize()!;
    for (const size of [
      viewport,
      { width: viewport.height, height: viewport.width },
    ]) {
      await page.setViewportSize(size);
      await expect(ten.getByRole('button')).toHaveCount(10);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      for (const name of ['Input level', 'Output level']) {
        const rail = stage.getByRole('meter', { name, exact: true });
        const bounds = await rail.boundingBox();
        expect(bounds?.width).toBeGreaterThan(0);
        expect(bounds?.width).toBeLessThan(24);
      }
    }
  } finally {
    await remove(request, revisions);
  }
});

test('mixed rig authoring: duplicate a pedal for one saved scene with a checked cursor', async ({
  page,
  request,
}, info) => {
  const document = manifest(`Pedal copy ${info.project.name}`, [
    { id: 'verse', name: 'Verse', value: 1 },
    { id: 'chorus', name: 'Chorus', value: 0.7 },
  ]);
  document.oxidal.graph.nodes.splice(1, 0, {
    id: 'ts9',
    kind: 'lv2',
    instance: 'ts9',
    audioInputs: 1,
    audioOutputs: 1,
    bypassed: false,
  } as never);
  document.oxidal.graph.edges = [
    { from: { node: 'in', port: 0 }, to: { node: 'ts9', port: 0 } },
    { from: { node: 'ts9', port: 0 }, to: { node: 'scene-gain', port: 0 } },
    { from: { node: 'scene-gain', port: 0 }, to: { node: 'out', port: 0 } },
  ];
  Object.assign(document.oxidal, {
    lv2: [
      {
        id: 'ts9',
        pluginUri: 'urn:oxidal:plugin:drive#mono',
        controls: { drive: 0.1, tone: 0.5 },
        assets: [],
        requiredFeatures: [],
      },
    ],
  });
  Object.assign(document.extensions['urn:oxidal:authoring'], {
    labels: { ts9: 'TS9 tight' },
  });
  const old = document.extensions['urn:oxidal:scenes:1'];
  const layouts = document.extensions as Record<string, unknown>;
  layouts['urn:oxidal:scenes:2'] = {
    ...old,
    scenes: old.scenes.map((scene, index) => ({
      ...scene,
      controls: [
        { node: 'ts9', symbol: 'drive', value: index === 0 ? 0.25 : 0.75 },
      ],
    })),
  };
  delete layouts['urn:oxidal:scenes:1'];
  document.requiredExtensions[1] = 'urn:oxidal:scenes:2';
  const first = await publish(request, document);
  const playing = await mockRig(page, request, first);
  let published = 0;
  page.on('request', (incoming) => {
    if (
      incoming.method() === 'POST' &&
      new URL(incoming.url()).pathname === '/api/v1/presets/rigs'
    )
      published++;
  });
  const versionsUrl = `/api/v1/presets/catalog/rig/${first}/versions`;
  const savedVersion = async () => {
    const response = await request.get(versionsUrl);
    expect(response.ok(), await response.text()).toBe(true);
    const view = await response.json();
    return view.preset.versions.find(
      (entry: { id: string }) => entry.id === view.preset.default_version,
    ).content as string;
  };
  let saved = first;
  try {
    await useClassicNavigation(page);
    await page.goto('/#rig');
    await openEditScenes(page);
    const grid = page.getByRole('dialog', { name: 'Edit scenes' });
    const dialog = page.getByRole('dialog', { name: 'Duplicate TS9 tight' });
    const save = dialog.getByRole('button', { name: 'Duplicate and save' });
    const open = async () => {
      await grid
        .getByRole('button', { name: 'More for TS9 tight', exact: true })
        .click();
      await page
        .getByRole('menuitem', { name: 'Duplicate with its settings' })
        .click();
      await dialog.getByLabel('Destination scene').selectOption('chorus');
      await expect(save).toBeEnabled();
    };
    await open();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(grid).toBeVisible();
    expect(published).toBe(0);

    await open();
    playing.changeCursor();
    // Polling can disable Save before the click lands. In either order the
    // stale copy must stay unpublished; do not wait for Save to re-enable.
    await save.evaluate((button: HTMLButtonElement) => button.click());
    await expect(dialog.getByRole('alert')).toContainText('changed');
    await expect(save).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect(published).toBe(0);
    await open();
    await save.click();
    await expect(grid.getByRole('status')).toContainText('on in Chorus');
    expect(published).toBe(1);
    expect(playing()).toBe(first);
    saved = await savedVersion();
    expect(saved).not.toBe(first);

    const reopened = await (
      await request.get(`/api/v1/presets/rigs/${saved}`)
    ).json();
    const split = reopened.manifest.extensions['urn:oxidal:scenes:3'];
    const copy = reopened.manifest.oxidal.lv2.find(
      (instance: { id: string }) => instance.id !== 'ts9',
    );
    expect(copy.controls).toEqual({ drive: 0.25, tone: 0.5 });
    expect(
      split.scenes.map((scene: { bypass: unknown }) => scene.bypass),
    ).toEqual([
      [{ node: copy.id, value: true }],
      [{ node: copy.id, value: false }],
    ]);
    expect(
      split.scenes.map((scene: { controls: unknown }) => scene.controls),
    ).toEqual([
      [{ node: 'ts9', symbol: 'drive', value: 0.25 }],
      [{ node: 'ts9', symbol: 'drive', value: 0.75 }],
    ]);
    expect(reopened.manifest.oxidal.graph.edges).toContainEqual({
      from: { node: 'ts9', port: 0 },
      to: { node: copy.id, port: 0 },
    });
    await playing.recall(saved);
    await page.reload();
    await openEditScenes(page);
    await expect(
      grid.getByRole('button', { name: 'TS9 tight (2) in Chorus' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      grid.getByRole('button', { name: 'TS9 tight (2) in Verse' }),
    ).toHaveAttribute('aria-pressed', 'false');
  } finally {
    await remove(request, [...new Set([first, saved])]);
  }
});

for (const count of [5, 7, 10]) {
  test(`mixed rig authoring: many scene paths (${count}) fold only confirmed silent branches`, async ({
    page,
    request,
  }) => {
    test.slow();
    await useTreeChain(page);
    const original = await request.post('/api/v1/presets', {
      data: readFileSync(
        new URL(
          '../../../crates/oxidal-presets/tests/fixtures/authored-current.t3kpreset',
          import.meta.url,
        ),
      ),
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    expect(original.ok(), await original.text()).toBe(true);
    const preset = (await original.json()) as Preset;
    const names = [
      'Clean',
      'Chime',
      'Crunch',
      'Lead',
      'Space',
      'Glass',
      'Bright',
      'Warm',
      'Heavy',
      'Bass',
    ].slice(0, count);
    const input = sceneRig(
      randomUUID(),
      `Many amps replay ${count}`,
      names.map((name) => ({
        id: name.toLowerCase(),
        kind: 'native',
        name,
        preset,
        source: { kind: 'original', preset: preset.sha256 },
      })),
      'tone3000-plugin:' + 'a'.repeat(40),
    );
    const document = JSON.parse(input.manifest_json);
    const layout = document.extensions['urn:oxidal:scenes:1'];
    const heavy = layout.scenes.find(
      (scene: { id: string }) => scene.id === 'heavy',
    )!;
    if (heavy) {
      heavy.name = 'Heavy + bass';
      for (const gain of heavy.gains)
        if (gain.port === names.length - 1) gain.value = 0.5;
    }
    const first = await publish(request, document, input.resources);
    const playing = await mockRig(page, request, first);
    try {
      await useClassicNavigation(page);
      await page.goto('/#rig');
      const route = page.getByRole('group', {
        name: 'Scene lanes',
        exact: true,
      });
      const cards = page.getByRole('group', { name: 'Scenes', exact: true });
      const phone = page.viewportSize()!.width < 768;
      const paths = route.locator('.route-path');
      await expect(paths).toHaveCount(phone ? 1 : count);
      // A tall tree opens at a readable size; fit it to reach its far end.
      if (!phone)
        await page.getByRole('button', { name: 'Fit the whole chain' }).click();
      const initialFold = route.getByRole('button', {
        name: phone
          ? new RegExp(`^Show ${count - 1} silent`)
          : `Fold ${count - 1} silent branches`,
      });
      await initialFold.click();
      await expect(paths).toHaveCount(phone ? count : 1);
      await cards.getByRole('button', { name: /^Scene 3: Crunch/ }).click();
      await expect(
        route.getByRole('group', { name: 'Scene 3 Crunch, sounding' }),
      ).toBeVisible();
      if (count === 5) {
        await openEditScenes(page);
        const grid = page.getByRole('dialog', { name: 'Edit scenes' });
        const chimeInCrunch = grid.getByRole('switch', {
          name: 'Chime branch in Crunch',
        });
        const chimeInClean = grid.getByRole('switch', {
          name: 'Chime branch in Clean',
        });
        await expect(chimeInCrunch).not.toBeChecked();
        await chimeInCrunch.click();
        await expect(chimeInCrunch).toBeChecked();
        await expect(chimeInClean).not.toBeChecked();
        await grid.getByRole('button', { name: 'Save scenes' }).click();
        await expect.poll(playing).not.toBe(first);
        const saved = await (
          await request.get(`/api/v1/presets/rigs/${playing()}`)
        ).json();
        const changed = saved.manifest.extensions[
          savedScenesKey(saved.manifest)!
        ].scenes.find((scene: { id: string }) => scene.id === 'crunch');
        expect(
          changed.gains
            .filter((gain: { port: number }) => gain.port === 1)
            .map((gain: { value: number }) => gain.value),
        ).toEqual([1, 1]);
      }
      if (count < 10) return;
      await cards.getByRole('button', { name: /^Scene 9: Heavy/ }).click();
      await expect(
        route.getByRole('group', { name: 'Scene 9 Heavy + bass, sounding' }),
      ).toBeVisible();
      await expect(
        route.getByRole('group', { name: 'Scene 10 Bass, sounding' }),
      ).toBeVisible();
      const blendFold = route.getByRole('button', {
        name: phone ? 'Fold 8 silent branches' : /^Show 8 silent/,
      });
      await blendFold.click();
      await expect(paths).toHaveCount(phone ? 2 : 10);
      expect(playing()).toBe(first);
    } finally {
      await remove(request, [...new Set([first, playing()])]);
    }
  });
}

function echoRig(name: string) {
  const document = manifest(name, [
    { id: 'clean', name: 'Clean', value: 1 },
    { id: 'lead', name: 'Lead', value: 0.5 },
  ]);
  const effect = {
    id: 'echo',
    kind: 'lv2',
    audioInputs: 1,
    audioOutputs: 1,
    instance: 'echo',
    bypassed: false,
  };
  document.oxidal.graph.nodes.splice(1, 0, effect);
  document.oxidal.graph.edges = [
    { from: { node: 'in', port: 0 }, to: { node: 'echo', port: 0 } },
    { from: { node: 'echo', port: 0 }, to: { node: 'scene-gain', port: 0 } },
    { from: { node: 'scene-gain', port: 0 }, to: { node: 'out', port: 0 } },
  ];
  Object.assign(document.oxidal, {
    lv2: [
      {
        id: 'echo',
        pluginUri: 'urn:oxidal:plugin:echo#mono',
        controls: {},
        assets: [],
        requiredFeatures: [],
      },
    ],
  });
  Object.assign(document.extensions['urn:oxidal:authoring'], {
    labels: { echo: 'Echo' },
  });
  return document;
}
test('mixed rig authoring: scene grid saves block On/Off with the initial scene in version 4 and reopens it', async ({
  page,
  request,
}, info) => {
  const document = echoRig(`Grid ${info.project.name} ${Date.now()}`);
  const first = await publish(request, document);
  const playing = await mockRig(page, request, first);
  try {
    await useClassicNavigation(page);
    await page.goto('/#rig');
    await openEditScenes(page);
    const grid = page.getByRole('dialog', { name: 'Edit scenes' });
    const cleanEcho = grid.getByRole('button', {
      name: /^Echo in Clean: /,
    });
    await expect(cleanEcho).toHaveAttribute('aria-pressed', 'true');
    await cleanEcho.click();
    await expect(cleanEcho).toHaveAttribute('aria-pressed', 'false');
    await expect(
      grid.getByRole('button', { name: 'Echo in Lead: On' }),
    ).toHaveAttribute('aria-pressed', 'true');
    // Edit scenes stays a sheet (the dock holds the C2 tools only).
    const saveScenes = grid.getByRole('button', {
      name: 'Save scenes',
      exact: true,
    });
    await expect(saveScenes).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('scene-grid.png') });
    await saveScenes.click();
    await expect.poll(playing).not.toBe(first);
    const saved = await (
      await request.get(`/api/v1/presets/rigs/${playing()}`)
    ).json();
    expect(saved.manifest.requiredExtensions).toContain('urn:oxidal:scenes:4');
    const scenes = saved.manifest.extensions['urn:oxidal:scenes:4'].scenes;
    expect(scenes.map((s: { bypass: unknown }) => s.bypass)).toEqual([
      [{ node: 'echo', value: true }],
      [{ node: 'echo', value: false }],
    ]);
    await page.reload();
    await openEditScenes(page);
    await expect(
      page
        .getByRole('dialog', { name: 'Edit scenes' })
        .getByRole('button', { name: 'Echo in Clean: Off' }),
    ).toHaveAttribute('aria-pressed', 'false');
  } finally {
    await remove(request, [first, playing()]);
  }
});
async function bind(
  request: APIRequestContext,
  revision: string,
  scenes: [string, number][],
) {
  const { revision: expected, ...map }: MidiMap = await (
    await request.get('/api/v1/midi/map')
  ).json();
  const existing = map.entries.find(
    ({ entry }) => entry.kind === 'rig' && entry.id === revision,
  );
  const response = await request.post('/api/v1/midi/map', {
    data: {
      ...map,
      expected_revision: expected,
      entries: [
        ...map.entries.filter((entry) => entry !== existing),
        {
          branch_bindings: [],
          parameter_bindings: [],
          ...existing,
          entry: { kind: 'rig', id: revision },
          bindings: scenes.map(([scene, controller]) => ({
            scene,
            program: null,
            controller,
          })),
        },
      ],
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
}
async function bindings(request: APIRequestContext, revision: string) {
  const map = await (await request.get('/api/v1/midi/map')).json();
  return (
    map.entries.find((e: { entry: { id: string } }) => e.entry.id === revision)
      ?.bindings ?? []
  ).map((b: { scene: string; controller: number }) => [b.scene, b.controller]);
}

test('mixed rig authoring: scenes move with their MIDI bindings and the last scene cannot be deleted', async ({
  page,
  request,
}, info) => {
  const name = `Scenes ${info.project.name} ${Date.now()}`;
  const first = await publish(
    request,
    manifest(name, [
      { id: 'clean', name: 'Clean', value: 1 },
      { id: 'lead', name: 'Lead', value: 0.5 },
    ]),
  );
  await bind(request, first, [
    ['clean', 70],
    ['lead', 71],
  ]);
  const playing = await mockRig(page, request, first);
  try {
    await useClassicNavigation(page);
    await page.goto('/#rig');
    const pads = page.getByRole('group', { name: 'Scenes' });
    await expect(
      pads.getByRole('button', { name: 'Scene 2: Lead' }),
    ).toBeVisible();
    // Move left from the pad's menu. The binding follows the scene.
    await sceneMenu(page, 'Lead');
    const menu = page.getByRole('dialog', { name: 'Scene 2: Lead' });
    await expect(
      menu.getByRole('menuitem', { name: 'Move right' }),
    ).toBeDisabled();
    await menu.getByRole('menuitem', { name: 'Move left' }).click();
    await expect(
      page.getByText(
        'Moved. MIDI bindings follow the scene, not its position.',
      ),
    ).toBeVisible();
    await expect(
      pads.getByRole('button', { name: 'Scene 1: Lead' }),
    ).toBeVisible();
    const moved = playing();
    expect(moved).not.toBe(first);
    expect((await bindings(request, moved)).sort()).toEqual([
      ['clean', 70],
      ['lead', 71],
    ]);
    // Discard must still be able to restore the original assignments.
    expect((await bindings(request, first)).sort()).toEqual([
      ['clean', 70],
      ['lead', 71],
    ]);
    // The working copy keeps the original name.
    const items = (await catalog(request)).items;
    expect(items.find((i) => i.id === moved)!.name).toBe(name);
    // Delete Clean, then the last scene is refused with the reason.
    await sceneMenu(page, 'Clean');
    await page
      .getByRole('dialog', { name: 'Scene 2: Clean' })
      .getByRole('menuitem', { name: 'Delete…' })
      .click();
    const confirm = page.getByRole('dialog', { name: 'Delete scene "Clean"?' });
    await expect(confirm).toContainText('Its MIDI binding is removed too.');
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('Scene Clean deleted.')).toBeVisible();
    await expect(pads.getByRole('button')).toHaveCount(2);
    expect(await bindings(request, playing())).toEqual([['lead', 71]]);
    const last = playing();
    await sceneMenu(page, 'Lead');
    await page
      .getByRole('dialog', { name: 'Scene 1: Lead' })
      .getByRole('menuitem', { name: 'Delete…' })
      .click();
    const refused = page.getByRole('dialog', { name: 'Cannot delete' });
    await expect(refused.getByRole('alert')).toHaveText(
      'A preset needs one scene.',
    );
    await refused.getByRole('button', { name: 'OK' }).click();
    expect(playing()).toBe(last);
  } finally {
    await remove(request, await current(request, [name]));
  }
});

test('mixed rig authoring: Copy to preset says what copies and refuses presets with nothing in common', async ({
  page,
  request,
}, info) => {
  const stamp = `${info.project.name} ${Date.now()}`;
  const source = await publish(
    request,
    manifest(`Lead ${stamp}`, [
      { id: 'clean', name: 'Clean', value: 1 },
      { id: 'lead', name: 'Lead', value: 0.5 },
    ]),
  );
  // Crunch sets a different level stage: nothing of the scene has a place there.
  const crunchName = `Crunch ${stamp}`;
  const crunch = await publish(
    request,
    manifest(crunchName, [{ id: 'rhythm', name: 'Rhythm', value: 0.8 }], {
      gain: 'mix-gain',
    }),
  );
  // Twin has the same level stage, so the scene copies exactly.
  const twinName = `Twin ${stamp}`;
  const twin = await publish(
    request,
    manifest(twinName, [{ id: 'rhythm', name: 'Rhythm', value: 0.8 }]),
  );
  await mockRig(page, request, source);
  try {
    await useClassicNavigation(page);
    await page.goto('/#rig');
    await sceneMenu(page, 'Lead');
    await page
      .getByRole('dialog', { name: 'Scene 2: Lead' })
      .getByRole('menuitem', { name: 'Copy to preset…' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Copy to preset' });
    const copy = dialog.getByRole('button', { name: 'Copy', exact: true });
    await dialog
      .getByLabel("Copy 'Lead' to")
      .selectOption({ label: crunchName });
    const plan = dialog.getByRole('list', { name: 'What copies' });
    await expect(plan).toContainText(
      `'Lead' cannot be copied to ${crunchName}: the two presets have no paths or effects in common.`,
    );
    // No block or path is shown by its internal id.
    await expect(plan).not.toContainText('mix-gain');
    await expect(copy).toBeDisabled();
    expect(
      (await catalog(request)).items.find((i) => i.name === crunchName)!.id,
    ).toBe(crunch);
    await dialog.getByLabel("Copy 'Lead' to").selectOption({ label: twinName });
    await expect(plan).toContainText('✓ Same blocks: settings copy exactly.');
    // Nothing is copied until confirmed.
    expect(
      (await catalog(request)).items.find((i) => i.name === twinName)!.id,
    ).toBe(twin);
    await copy.click();
    await expect(
      page.getByText(`"Lead" copied to ${twinName} as scene 2.`),
    ).toBeVisible();
    const saved = (await catalog(request)).items.find(
      (i) => i.name === twinName && i.id !== twin,
    )!;
    const document = await (
      await request.get(`/api/v1/presets/rigs/${saved.id}`)
    ).json();
    expect(
      (
        document.manifest.extensions['urn:oxidal:scenes:2'] ??
        document.manifest.extensions['urn:oxidal:scenes:1']
      ).scenes.map((s: { name: string; gains: { value: number }[] }) => [
        s.name,
        s.gains[0]!.value,
      ]),
    ).toEqual([
      ['Rhythm', 0.8],
      ['Lead', 0.5],
    ]);
  } finally {
    await remove(
      request,
      await current(request, [`Lead ${stamp}`, crunchName, twinName]),
    );
  }
});

test('mixed rig authoring: copy one block into a saved scene and refuse a stale version', async ({
  page,
  request,
}, info) => {
  // Two real publishes, a save, two reloads, a competing edit and cleanup.
  test.slow();
  const stamp = Date.now();
  const name = `Copy EQ ${info.project.name} ${stamp}`;
  const staleName = `${name} stale`;
  const scenesKey = 'urn:oxidal:scenes:3';
  const eqUri = 'urn:fixture:equalizer';
  const eqDocument = (label: string) => {
    const document = manifest(label, [
      { id: 'lead', name: 'Lead', value: 1 },
      { id: 'dirt', name: 'Dirt', value: 0.6 },
    ]);
    const blocks = [
      { id: 'lead-eq', instance: 'lead-instance', uri: eqUri },
      { id: 'dirt-eq', instance: 'dirt-instance', uri: eqUri },
      { id: 'other-fx', instance: 'other-fx', uri: 'urn:fixture:chorus' },
    ];
    document.oxidal.graph.nodes.splice(
      1,
      0,
      ...blocks.map(({ id, instance }) => ({
        id,
        instance,
        kind: 'lv2',
        audioInputs: 1,
        audioOutputs: 1,
        bypassed: false,
      })),
    );
    const chain = ['in', ...blocks.map(({ id }) => id), 'scene-gain', 'out'];
    document.oxidal.graph.edges = chain.slice(1).map((node, index) => ({
      from: { node: chain[index]!, port: 0 },
      to: { node, port: 0 },
    }));
    Object.assign(document.oxidal, {
      lv2: blocks.map(({ instance, uri }) => ({
        id: instance,
        pluginUri: uri,
        controls: { mid_gain: 0 },
        assets: [],
        requiredFeatures: [],
      })),
    });
    Object.assign(document.extensions['urn:oxidal:authoring'], {
      labels: {
        'lead-eq': 'Lead EQ',
        'dirt-eq': 'Dirt EQ',
        'other-fx': 'Chorus',
      },
    });
    const legacyKey = 'urn:oxidal:scenes:1';
    return {
      ...document,
      extensions: {
        'urn:oxidal:gain:1': document.extensions['urn:oxidal:gain:1'],
        'urn:oxidal:authoring': document.extensions['urn:oxidal:authoring'],
        [scenesKey]: {
          fade_ms: document.extensions[legacyKey].fade_ms,
          scenes: document.extensions[legacyKey].scenes.map((scene, i) => ({
            ...scene,
            controls: [
              { node: 'lead-eq', symbol: 'mid_gain', value: i ? 1 : 5 },
              { node: 'dirt-eq', symbol: 'mid_gain', value: i ? -2 : 0 },
            ],
            bypass: blocks.map(({ id }) => ({
              node: id,
              value: i === 1 && id === 'dirt-eq',
            })),
          })),
        },
      },
      requiredExtensions: document.requiredExtensions.map((key) =>
        key === legacyKey ? scenesKey : key,
      ),
    };
  };
  const versions = async (revision: string) =>
    (
      await request.get(`/api/v1/presets/catalog/rig/${revision}/versions`)
    ).json();
  const initial = eqDocument(name);
  const staleDocument = eqDocument(staleName);
  const first = await publish(request, initial);
  const staleFirst = await publish(request, staleDocument);
  const writes = audioWrites(page);
  await useClassicNavigation(page);
  const preparePage = async (revision: string, reload: boolean) => {
    const playing = await mockRig(page, request, revision);
    await page.route('**/api/v1/plugins/lv2?*', (route) =>
      route.fulfill({
        json: {
          sample_rate: 48000,
          plugins: [
            {
              uri: eqUri,
              name: 'EQ',
              ports: [
                {
                  index: 0,
                  symbol: 'mid_gain',
                  name: 'Mid gain',
                  unit: 'dB',
                  minimum: -20,
                  maximum: 20,
                  audio: false,
                  input: true,
                  output: false,
                  control: true,
                  integer: false,
                  logarithmic: false,
                  toggled: false,
                  latency: false,
                },
              ],
            },
          ],
        },
      }),
    );
    if (reload) await page.reload();
    else await page.goto('/#rig');
    return playing;
  };
  const review = async () => {
    await sceneMenu(page, 'Lead');
    await page.getByRole('menuitem', { name: 'Copy block settings…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Copy block settings' });
    await dialog.getByLabel('Destination scene').selectOption('dirt');
    return dialog;
  };
  try {
    const playing = await preparePage(first, false);
    let dialog = await review();
    await dialog.getByLabel('Destination block').selectOption('other-fx');
    await expect(
      dialog.getByRole('button', { name: 'Copy and save' }),
    ).toBeDisabled();
    await expect(dialog.getByText(/same effect plugin/)).toBeVisible();
    await dialog.getByLabel('Destination block').selectOption('dirt-eq');
    const preview = dialog.getByRole('row', { name: /Mid gain.*-2 dB.*5 dB/ });
    await expect(preview).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect((await versions(first)).preset.versions[0].content).toBe(first);

    dialog = await review();
    await dialog.getByLabel('Destination block').selectOption('dirt-eq');
    await dialog.getByRole('button', { name: 'Copy and save' }).click();
    await expect(page.getByText(/Copied settings to Dirt in/)).toBeVisible();
    expect(playing()).toBe(first);
    const saved = (await versions(first)).preset.versions[0].content as string;
    expect(saved).not.toBe(first);
    const reopened = await (
      await request.get(`/api/v1/presets/rigs/${saved}`)
    ).json();
    const before = initial.extensions[scenesKey].scenes;
    expect(reopened.manifest.oxidal).toEqual(initial.oxidal);
    expect(reopened.manifest.extensions[scenesKey].scenes[0]).toEqual(
      before[0],
    );
    expect(reopened.manifest.extensions[scenesKey].scenes[1]).toEqual({
      ...before[1],
      controls: [
        { node: 'lead-eq', symbol: 'mid_gain', value: 1 },
        { node: 'dirt-eq', symbol: 'mid_gain', value: 5 },
      ],
    });
    await preparePage(saved, true);
    dialog = await review();
    await dialog.getByLabel('Destination block').selectOption('dirt-eq');
    await expect(
      dialog.getByText('The destination already has these settings.'),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

    await preparePage(staleFirst, true);
    dialog = await review();
    await dialog.getByLabel('Destination block').selectOption('dirt-eq');
    const copy = dialog.getByRole('button', { name: 'Copy and save' });
    await expect(copy).toBeEnabled();
    const reviewed = await versions(staleFirst);
    const selected = reviewed.preset.versions[0];
    const competing = structuredClone(staleDocument);
    competing.extensions[scenesKey].scenes[1]!.controls[1]!.value = 9;
    const raced = await request.post('/api/v1/presets/rigs', {
      data: {
        manifest_json: JSON.stringify(competing),
        resources: {},
        source: { kind: 'rig', id: staleFirst },
        version_target: {
          first: reviewed.preset.logical_id.slice('rig:'.length),
          version: selected.id,
          expected_content: staleFirst,
          expected_revision: reviewed.catalog_revision,
          request_id: randomUUID(),
        },
      },
    });
    expect(raced.ok(), await raced.text()).toBe(true);
    const competingRevision = (await raced.json()).revision;
    await copy.click();
    await expect(dialog.getByRole('alert')).toContainText(
      'The saved version changed',
    );
    await expect(copy).toBeDisabled();
    expect((await versions(staleFirst)).preset.versions[0].content).toBe(
      competingRevision,
    );
    expect(writes).toEqual([]);
  } finally {
    await remove(request, await current(request, [name, staleName]));
  }
});

test('mixed rig authoring: a shared Echo card follows the active scene', async ({
  page,
  request,
}) => {
  const document = echoRig('Shared Echo');
  const layout = document.extensions['urn:oxidal:scenes:1'];
  writeScenes(document as RigDocument['manifest'], {
    ...layout,
    scenes: layout.scenes.map((scene, index) => ({
      ...scene,
      controls: [{ node: 'echo', symbol: 'time', value: index ? 610 : 375 }],
    })),
  });
  const revision = await publish(request, document);
  try {
    await mockRig(page, request, revision, [
      {
        target: { kind: 'lv2', node: 'echo', symbol: 'time' },
        label: 'Time',
        value: 375,
        minimum: 20,
        maximum: 4000,
        toggle: false,
        integer: true,
        logarithmic: false,
        display: '375',
      },
      {
        target: { kind: 'lv2', node: 'echo', symbol: 'feedback' },
        label: 'Feedback',
        value: 42,
        minimum: 0,
        maximum: 100,
        toggle: false,
        integer: true,
        logarithmic: false,
        display: '42',
      },
    ]);
    await page.addInitScript(() => {
      localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus'));
      localStorage.setItem('oxidal.rig.chain-view.2', JSON.stringify('map'));
    });
    await page.goto('/#rig');
    const focus = page.getByRole('region', { name: 'Focus rig' });
    const echo = focus
      .locator('[data-block] > button')
      .filter({ hasText: 'Echo' });
    const time = echo.locator(
      '[data-slot="block-reading"][data-symbol="time"]',
    );
    const feedback = echo.locator(
      '[data-slot="block-reading"][data-symbol="feedback"]',
    );
    await expect(time).toBeVisible();
    await expect(feedback).toBeVisible();
    await expect(time).toHaveAttribute('data-varies', 'true');
    await expect(feedback).not.toHaveAttribute('data-varies', 'true');
    await expect(time).toContainText(/Time.*375/i);
    const underline = time.locator('[data-slot="scene-underline"]');
    await expect(underline).toHaveCSS('text-decoration-line', 'underline');
    await expect(feedback.locator('[data-slot="scene-underline"]')).toHaveCount(
      0,
    );
    const colour = () =>
      underline.evaluate((el) => getComputedStyle(el).textDecorationColor);
    const cleanColour = await colour();
    await focus.getByRole('button', { name: 'Scenes · Clean' }).click();
    await page.getByRole('button', { name: 'Scene 2: Lead' }).click();
    await expect(time).toContainText(/Time.*610/i);
    await expect.poll(colour).not.toBe(cleanColour);
    await expect(feedback).toContainText('42');
    await page.getByRole('button', { name: 'Scene 1: Clean' }).click();
    await expect(echo).toContainText(/Time.*375/i);
    await expect(echo).not.toContainText('610');
    await expect.poll(colour).toBe(cleanColour);
  } finally {
    await remove(request, [revision]);
  }
});

test('Focus keeps the folded scene bar clear of the toolbars', async ({
  page,
  request,
}) => {
  const revision = await publish(request, echoRig('Folded bars'));
  await mockRig(page, request, revision);
  try {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto('/#rig');
    await page.getByRole('button', { name: 'Fold', exact: true }).click();
    for (const width of [1280, 1500, 1803, 2200]) {
      await page.setViewportSize({ width, height: 1000 });
      const scene = page.locator(".focus-top[data-folded='true']");
      await expect(scene).toBeVisible();
      // The toolbars grow with their tools and the loaded count.
      await expect
        .poll(async () => {
          const bar = (await scene.boundingBox())!;
          const tools = (await page
            .getByRole('button', { name: /^Transpose/ })
            .first()
            .boundingBox())!;
          return bar.y + bar.height <= tools.y;
        })
        .toBe(true);
    }
  } finally {
    await remove(request, [revision]);
  }
});

test('Focus pins Scenes beside a block and restores folded scenes', async ({
  page,
  request,
}) => {
  const revision = await publish(request, echoRig('Sticky scenes'));
  await mockRig(page, request, revision);
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#rig');
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    await button('Scenes · Clean').click();
    await button('Pin Scenes').click();
    const scenes = page.getByRole('region', { name: 'Pinned Scenes' });
    await expect(scenes).toBeVisible();
    await page
      .locator('[data-block] > button')
      .filter({ hasText: 'Echo' })
      .first()
      .click();
    const block = page.getByRole('region', { name: 'Block controls' });
    await expect(block).toBeVisible();
    await expect(scenes).toBeVisible();
    const left = await scenes.boundingBox();
    const right = await block.boundingBox();
    expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x);
    await button('Fold Scenes').click();
    await expect(scenes).toBeHidden();
    await button('Show pinned Scenes').click();
    await expect(scenes).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .locator('[data-block] > button')
      .filter({ hasText: 'Echo' })
      .first()
      .click();
    await expect(block).toBeVisible();
    await expect(scenes).toBeHidden();
    await button('Show pinned Scenes').click();
    await expect(block).toBeHidden();
    await button('Unpin Scenes').click();
    await expect(button('Pin Scenes')).toBeVisible();
  } finally {
    await remove(request, [revision]);
  }
});

test('Pinned Scenes opens with every preset until it is unpinned', async ({
  page,
  request,
}) => {
  const first = await publish(request, echoRig('Pinned one'));
  const second = await publish(request, echoRig('Pinned two'));
  const playing = await mockRig(page, request, first);
  try {
    await page.goto('/#rig');
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    const title = (name: string) =>
      page.getByRole('button', { name: 'Playing preset: ' + name });
    await expect(title('Pinned one')).toBeVisible();
    await button('Scenes · Clean').click();
    await button('Pin Scenes').click();
    const scenes = page.getByRole('region', { name: 'Pinned Scenes' });
    await expect(scenes).toBeVisible();
    // A footswitch, another screen or the arrows change the preset.
    await playing.recall(second);
    await expect(title('Pinned two')).toBeVisible();
    await expect(scenes).toBeVisible();
    await expect(
      scenes.getByRole('button', { name: 'Scene 2: Lead' }),
    ).toBeVisible();
    await page.reload();
    await expect(scenes).toBeVisible();
    await button('Unpin Scenes').click();
    await playing.recall(first);
    await expect(title('Pinned one')).toBeVisible();
    await expect(button('Pin Scenes')).toBeHidden();
  } finally {
    await remove(request, [first, second]);
  }
});

test('Focus reports bank order and standby readiness independently', async ({
  page,
  request,
}) => {
  const revision = await publish(request, echoRig('Bank meter'));
  const other = await publish(request, echoRig('Standby meter'));
  const playing = await mockRig(
    page,
    request,
    revision,
    [],
    [
      { revision: other, name: 'Standby meter' },
      { revision, name: 'Bank meter' },
    ],
  );
  await page.route('**/api/v1/rig-audio', async (route) => {
    if (route.request().method() === 'POST') {
      const { action } = route.request().postDataJSON();
      if (action.kind === 'switch')
        await playing.recall(action.command.revision);
    }
    await route.fallback();
  });
  const monitor = await (await request.get('/api/v1/monitor')).json();
  let sequence = monitor.sequence;
  await page.route('**/api/v1/monitor', (route) =>
    route.fulfill({
      json: {
        ...monitor,
        sequence: ++sequence,
        source: 'Mixed rig',
        rig_phase: 'running',
        preset: { kind: 'rig', id: playing() },
      },
    }),
  );
  const revisions = [other, revision];
  const input = 'SINCO';
  const session = playing.connectController(input);
  const map = await (await request.get('/api/v1/midi/map')).json();
  await page.route('**/api/v1/midi/map', (route) =>
    route.fulfill({
      json: {
        ...map,
        input,
        bank_profiles: [
          {
            input,
            channel: 1,
            chocolate: true,
            auto_scene: true,
            scenes: 0,
            entries: revisions,
          },
        ],
      },
    }),
  );
  const role = {
    input,
    rig_session: session,
    map_revision: map.revision,
    page_start: 0,
    selected: 0,
  };
  await page.route('**/api/v1/midi/action', (route) =>
    route.fulfill({
      json: { seq: 1, ok: true, message: '', auto_scenes: [role] },
    }),
  );
  await page.route('**/api/v1/presets/keep-ready', (route) =>
    route.fulfill({ json: { revisions } }),
  );
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#rig');
    const scene = page.getByRole('button', { name: 'Scenes 1 of 2 – Clean' });
    await expect(scene).toBeVisible();
    await page
      .locator('[data-block] > button')
      .filter({ hasText: 'Echo' })
      .first()
      .click();
    await expect(
      page.getByRole('region', { name: 'Block controls' }),
    ).toBeVisible();
    await expect(scene).toBeVisible();
    await page.evaluate(
      (role) =>
        window.dispatchEvent(
          new CustomEvent('oxidal-bank-roles', { detail: [role] }),
        ),
      role,
    );
    await expect(
      page.getByRole('button', { name: 'Auto Scene A again → Rigs' }),
    ).toBeVisible();
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('oxidal-bank-roles', { detail: [] }),
      ),
    );
    await expect(
      page.getByRole('button', { name: 'Auto Scene Rigs' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Fold controls' }).click();
    const loaded = page.getByRole('button', { name: /2 loaded/ });
    const list = page.getByRole('dialog', { name: 'Loaded presets' });
    const rows = list.getByRole('listitem');
    await loaded.click();
    await expect(rows).toHaveText([
      /Slot 1\s+Standby meter\s+Ready/,
      /Slot 2\s+Bank meter\s+Playing/,
    ]);
    await page.keyboard.press('Escape');
    const slot = page.getByRole('button', { name: 'Gapless Bank 2 of 2' });
    await slot.click();
    await expect(
      page.getByRole('dialog', { name: 'Gapless Bank' }),
    ).toContainText('1 ready');
    await page.keyboard.press('Escape');
    revisions.pop();
    await page.evaluate(() =>
      window.dispatchEvent(new Event('oxidal-bank-change')),
    );
    await expect(
      page.getByRole('button', { name: 'Gapless Bank Outside · 1' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Source Mine · LV2' }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Gapless Bank Outside · 1' })
      .click();
    await page.getByRole('button', { name: 'Open Gapless Bank' }).click();
    await expect(page).toHaveURL(/#library\/gapless$/);
    await expect(
      page.getByRole('region', { name: 'Manage Gapless Bank' }),
    ).toBeVisible();

    // The loaded presets follow the same order, and a switch moves no row.
    await page.goto('/#rig');
    await loaded.click();
    await expect(rows).toHaveText([
      /Slot 1\s+Standby meter\s+Ready/,
      /Bank meter\s+Outside bank\s+Playing/,
    ]);
    await expect(rows.last()).not.toContainText('Slot');
    revisions.splice(0, 1, revision, other);
    await page.evaluate(() =>
      window.dispatchEvent(new Event('oxidal-bank-change')),
    );
    await expect(rows).toHaveText([
      /Slot 1\s+Bank meter\s+Playing/,
      /Slot 2\s+Standby meter\s+Ready/,
    ]);
    await list.getByRole('button', { name: /Standby meter/ }).click();
    await expect(rows).toHaveText([
      /Slot 1\s+Bank meter\s+Ready/,
      /Slot 2\s+Standby meter\s+Playing/,
    ]);
    await expect(
      page.getByRole('button', { name: 'Gapless Bank 2 of 2' }),
    ).toBeVisible();
    await list.getByRole('button', { name: 'Open Gapless Bank' }).click();
    await expect(list).toBeHidden();
    await expect(page).toHaveURL(/#library\/gapless$/);
  } finally {
    await remove(request, [revision, other]);
  }
});

test('Focus keeps the Classic empty heading out of an audio restart', async ({
  page,
  request,
}) => {
  const revision = await publish(request, echoRig('Restart test'));
  const playing = await mockRig(page, request, revision);
  try {
    await page.goto('/#rig');
    const title = page.getByTestId('active-preset');
    await expect(title).toHaveText('Restart test');
    playing.restart();
    await expect(page.locator('.rig-editor')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await expect(title).toBeHidden();
    await expect(
      page
        .getByText('No preset playing', { exact: true })
        .filter({ visible: true }),
    ).toHaveCount(0);
    await playing.recall(revision);
    await expect(title).toHaveText('Restart test');
    await expect(page.locator('.rig-editor')).not.toHaveAttribute(
      'aria-busy',
      'true',
    );
  } finally {
    await remove(request, [revision]);
  }
});

/** Sends `bank` events on the page's own device event stream. */
async function bankFeed(page: Page) {
  await page.addInitScript(() => {
    const Real = window.EventSource;
    window.EventSource = class extends Real {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        Object.assign(window, { oxidalEvents: this });
      }
    };
  });
  return (record: object) =>
    page.evaluate((data) => {
      const { oxidalEvents } = window as unknown as {
        oxidalEvents: EventTarget;
      };
      oxidalEvents.dispatchEvent(new MessageEvent('bank', { data }));
    }, JSON.stringify(record));
}

for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 344, height: 882 },
])
  test(`the Rig says how far the Gapless Bank has loaded at ${width} px`, async ({
    page,
    request,
  }) => {
    const revision = await publish(request, echoRig('Bank opener'));
    const other = await publish(request, echoRig('Bank second'));
    const playing = await mockRig(
      page,
      request,
      revision,
      [],
      [{ revision, name: 'Bank opener' }],
    );
    await page.route('**/api/v1/presets/keep-ready', (route) =>
      route.fulfill({ json: { revisions: [revision, other] } }),
    );
    const actions: string[] = [];
    await page.route('**/api/v1/rig-audio', async (route) => {
      if (route.request().method() === 'POST')
        actions.push(route.request().postDataJSON().action.kind);
      await route.fallback();
    });
    const monitor = await (await request.get('/api/v1/monitor')).json();
    let sequence = monitor.sequence;
    await page.route('**/api/v1/monitor', (route) =>
      route.fulfill({
        json: {
          ...monitor,
          sequence: ++sequence,
          source: 'Mixed rig',
          rig_phase: 'running',
          preset: { kind: 'rig', id: revision },
        },
      }),
    );
    const send = await bankFeed(page);
    const record = (state: string, ready: number, second: string) => ({
      state,
      ready,
      total: 2,
      elapsed_ms: 900,
      current: state === 'preparing' ? other : null,
      presets: [
        { revision, name: 'Bank opener', state: 'ready' },
        { revision: other, name: 'Bank second', state: second },
      ],
    });
    const wide = width > 1200;
    const button = (name: string | RegExp) =>
      page.getByRole('button', { name });
    const details = page.getByRole('dialog', { name: 'Gapless Bank' });
    const fits = async () =>
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
    try {
      await page.setViewportSize({ width, height });
      await page.goto('/#rig');
      await expect(page.getByTestId('active-preset')).toHaveText('Bank opener');

      playing.restart();
      await expect(page.getByText('Preparing preset…')).toBeVisible();
      await send(record('preparing', 1, 'preparing'));
      await expect(
        page.locator('[data-rig-switching]').getByText('Preparing 1/2'),
      ).toBeVisible();
      // The side reading stays in its place; a phone has only the card.
      await expect(button(/^Gapless Bank Preparing 1\/2/)).toHaveCount(
        wide ? 1 : 0,
      );
      await button('Gapless Bank details').click();
      await expect(details).toContainText(
        '1 of 2 ready. Preparing Bank second.',
      );
      await fits();
      await page.keyboard.press('Escape');

      // The active preset starts on its own, and the screen says why.
      await send({
        ...record('failed', 1, 'failed'),
        failure: {
          reason: 'capture is missing',
          preset: other,
          name: 'Bank second',
        },
      });
      await expect(
        page.getByText('Starting only the active preset'),
      ).toBeVisible();
      await playing.recall(revision);
      const news = button(
        wide
          ? 'Gapless Bank Not loaded, needs attention'
          : 'Gapless Bank Not loaded',
      );
      await expect(news).toBeVisible();
      await news.click();
      await expect(details).toContainText(
        'Could not load Bank second. Capture is missing.',
      );
      await fits();
      await details.getByRole('button', { name: 'Try again' }).click();
      await expect.poll(() => actions).toContain('restart');
      await page.keyboard.press('Escape');

      await send(record('ready', 2, 'ready'));
      if (wide) {
        await button('Gapless Bank 1 of 2').click();
        await expect(details).toContainText('2 presets loaded in 0.9 s.');
      } else {
        await button('Rig options').click();
        await button(/^Gapless Bank 1 of 2/).click();
        await expect(
          page.getByRole('dialog', { name: 'Loaded presets' }),
        ).toContainText('2 presets loaded in 0.9 s.');
      }
      await fits();
    } finally {
      await remove(request, [revision, other]);
    }
  });

test('mixed rig authoring: Focus uses the playing rig and keeps layout gestures silent', async ({
  page,
  request,
}, info) => {
  test.setTimeout(150000);
  const name = 'After hours';
  const revision = await publish(request, echoRig(name));
  const target = { kind: 'lv2' as const, node: 'echo', symbol: 'time' };
  await mockRig(page, request, revision, [
    {
      target,
      label: 'Time',
      value: 375,
      saved: 375,
      minimum: 20,
      maximum: 4000,
      toggle: false,
      integer: true,
      logarithmic: false,
      display: '375 ms',
    },
    ...['Feedback', 'Mix'].map((label, index) => ({
      target: { ...target, symbol: label.toLowerCase() },
      label,
      value: index ? 28 : 42,
      minimum: 0,
      maximum: 100,
      toggle: false,
      integer: true,
      logarithmic: false,
      display: index ? '28 %' : '42 %',
    })),
  ]);
  const sent: { kind: string; command?: { target: unknown; value: number } }[] =
    [];
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/api/v1/rig-audio'))
      sent.push(req.postDataJSON().action);
  });
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  const focus = page.getByRole('region', { name: 'Focus rig' });
  let resume!: () => void;
  const blocked = new Promise<void>((resolve) => {
    resume = resolve;
  });
  // More than one reader can ask for the rig at startup. Hold every
  // response until the loading screen has been measured.
  await page.route('**/api/v1/rig-audio', async (route) => {
    await blocked;
    await route.fallback();
  });
  try {
    try {
      await page.goto('/#rig');
      await expect(page.getByTestId('active-preset')).toBeHidden();
      const startup = page.locator('[data-focus-startup] [role="status"]');
      await expect(startup).toHaveText('Loading the rig…');
      await expect(
        page
          .getByText('Loading the rig…', { exact: true })
          .filter({ visible: true }),
      ).toHaveCount(1);
      await expect
        .poll(() =>
          startup.evaluate((node) => {
            const box = node.getBoundingClientRect();
            return Math.max(
              Math.abs(box.x + box.width / 2 - innerWidth / 2),
              Math.abs(box.y + box.height / 2 - innerHeight / 2),
            );
          }),
        )
        .toBeLessThan(1);
      await expect(
        page.getByRole('heading', { name: 'Audio stopped' }),
      ).toHaveCount(0);
      await expect(
        page.getByText('No preset playing', { exact: true }),
      ).toHaveCount(0);
    } finally {
      resume();
    }
    await expect(page.getByTestId('active-preset')).toHaveText(name);
    await expect(focus).toBeVisible();
    await expect(page.locator('[data-focus-startup]')).toHaveCount(0);
    await button('Rig options').click();
    await button('Use Classic layout').click();
    await expect(focus).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('active-preset')).toHaveText(name, {
      timeout: 45000,
    });
    await expect(focus).toHaveCount(0);
    await openCapsule(page);
    await button('More preset actions').click();
    await button('Use Focus layout').click();
    await expect(focus).toBeVisible();
    await expect(button('Scenes · Clean')).toBeVisible();
    await page.mouse.move(2, 2);
    await page.waitForTimeout(500);
    await page.screenshot({
      scale: 'css',
      path: info.outputPath('opened.png'),
    });
    const echo = focus
      .locator('[data-block] > button')
      .filter({ hasText: 'Echo' })
      .first();
    await echo.click();
    await expect(
      focus.getByRole('region', { name: 'Block controls' }),
    ).toBeVisible();
    await page.screenshot({
      scale: 'css',
      path: info.outputPath('selected.png'),
    });
    await button('Fold controls').click();
    await button('Fit rig').click();
    await page.waitForTimeout(350);
    const box = await echo.boundingBox();
    if (!box) throw new Error('Echo card missing');
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 35, y + 36, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(async () => Math.round((await echo.boundingBox())!.x - box.x))
      .toBeGreaterThan(20);
    await button('Tidy').click();
    await expect
      .poll(async () => Math.abs((await echo.boundingBox())!.x - box.x))
      .toBeLessThan(2);
    await echo.click();
    expect(sent).toEqual([]);
    const slider = focus.getByRole('slider', {
      name: 'Echo Time',
      exact: true,
    });
    const canvas = focus.getByRole('application', { name: /^Signal chain/ });
    const beforeZoom = (await echo.boundingBox())!;
    const controlWidth = (await slider.boundingBox())!.width;
    await canvas.press('+');
    await expect
      .poll(async () => (await echo.boundingBox())!.width)
      .toBeGreaterThan(beforeZoom.width);
    await canvas.evaluate(async (el) => {
      await Promise.all(
        el
          .getAnimations({ subtree: true })
          .filter(
            (animation) =>
              animation instanceof CSSTransition &&
              animation.transitionProperty === 'transform',
          )
          .map((animation) => animation.finished),
      );
    });
    const zoomed = (await echo.boundingBox())!;
    expect((await slider.boundingBox())!.width).toBeCloseTo(controlWidth, 0);
    await slider.press('ArrowRight');
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({
      kind: 'control',
      command: { target, value: 376 },
    });
    await expect(slider).toHaveAttribute('aria-valuenow', '376');
    const unsaved = focus.locator('[data-slot="unsaved-block"]');
    await expect(unsaved).toHaveCount(1);
    await expect(echo).toContainText('Unsaved');
    const edited = (await echo.boundingBox())!;
    for (const axis of ['x', 'y', 'width'] as const)
      expect(edited[axis]).toBeCloseTo(zoomed[axis], 0);
    await page.getByRole('button', { name: /^Review & undo/ }).click();
    await page.screenshot({
      scale: 'css',
      path: info.outputPath('review-change.png'),
    });
    await page.getByRole('button', { name: /^Undo: Echo .*Time/ }).click();
    await expect(slider).toHaveAttribute('aria-valuenow', '375');
    await expect(unsaved).toHaveCount(0);
    expect(sent[1]).toMatchObject({
      kind: 'control',
      command: { target, value: 375 },
    });
    await page.keyboard.press('Escape');
    await expect(button('Scenes · Clean')).toContainText('Clean');
    await button('Scenes · Clean').click();
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      const editor = focus.getByRole('region', { name: 'Scenes editor' });
      const dragScenePanel = async (dx: number) => {
        const before = await editor.boundingBox();
        const grip = await editor.getByTitle('Drag controls').boundingBox();
        if (!before || !grip) throw new Error('Scene panel not visible');
        const x = grip.x + grip.width / 2;
        const y = grip.y + grip.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        // A tall panel docked right has 8 px above it before it meets the
        // header; how tall depends on the fonts of the system.
        await page.mouse.move(x + dx, y - 8, { steps: 4 });
        const atPointer = async () => {
          const box = await editor.boundingBox();
          expect(box!.x).toBeCloseTo(before.x + dx, 0);
          expect(box!.y).toBeCloseTo(before.y - 8, 0);
          expect(box!.width).toBeCloseTo(before.width, 0);
          expect(box!.height).toBeCloseTo(before.height, 0);
        };
        try {
          await expect(atPointer).toPass({ timeout: 2500 });
        } finally {
          await page.mouse.up();
        }
        await atPointer();
      };
      await dragScenePanel(18);
      await button('Dock controls right').click();
      await button('Fold controls').click();
      await button('Scenes · Clean').click();
      await dragScenePanel(-18);
    }
    await button('Scene 2: Lead').click();
    await expect(button('Scenes · Lead')).toBeVisible();
    await button('Rig options').click();
    await button('Use Classic layout').click();
    await expect(focus).toHaveCount(0);
    await expect(page.getByTestId('active-preset')).toHaveText(name);
    expect(sent.map((c) => c.kind)).toEqual(['control', 'control', 'scene']);
  } finally {
    await remove(request, [revision]);
  }
});

test('mixed rig authoring: Focus ignores a late graph after another recall', async ({
  page,
  request,
}) => {
  test.setTimeout(150000);
  const start = await publish(request, echoRig('First song'));
  const slow = await publish(request, echoRig('Slow song'));
  const last = await publish(request, echoRig('Last song'));
  const playing = await mockRig(page, request, start);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writes = audioWrites(page);
  await page.addInitScript(() =>
    localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus')),
  );
  const focus = page.getByRole('region', { name: 'Focus rig' });
  const title = page.getByTestId('active-preset');
  try {
    await page.goto('/#rig');
    await expect(title).toHaveText('First song');
    await focus
      .locator('[data-block] > button')
      .filter({ hasText: 'Echo' })
      .first()
      .click();
    await expect(
      focus.getByRole('button', { name: 'Fold controls' }),
    ).toBeVisible();
    await page.route('**/api/v1/presets/rigs/' + slow, async (route) => {
      await gate;
      await route.continue();
    });
    await playing.recall(slow);
    await expect(focus.getByText('Loading signal path…')).toBeVisible({
      timeout: 20000,
    });
    // The last map stays in view, out of reach, until the next one is ready.
    await expect(focus.locator('[data-block]')).toHaveCount(1);
    await expect(focus.locator('[inert] [data-block]')).toHaveCount(1);
    await expect(
      focus.getByRole('button', { name: 'Save preset', disabled: false }),
    ).toHaveCount(0);
    await playing.recall(last);
    await expect(title).toHaveText('Last song', { timeout: 20000 });
    const response = page.waitForResponse((res) =>
      res.url().endsWith('/api/v1/presets/rigs/' + slow),
    );
    release();
    await (await response).finished();
    await expect(focus.getByText('Loading signal path…')).toHaveCount(0);
    await expect(
      focus.locator('[data-block] > button').filter({ hasText: 'Echo' }),
    ).toBeVisible();
    await expect(title).toHaveText('Last song');
    expect(writes).toEqual([]);
  } finally {
    release();
    await remove(request, [start, slow, last]);
  }
});

test('mixed rig authoring: Focus retries a missing or mismatched signal path without restarting audio', async ({
  page,
  request,
}) => {
  const first = await publish(request, echoRig('First path'));
  const second = await publish(request, echoRig('Second path'));
  const playing = await mockRig(page, request, first);
  const writes = audioWrites(page);
  await page.addInitScript(() =>
    localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus')),
  );
  const focus = page.getByRole('region', { name: 'Focus rig' });
  const title = page.getByTestId('active-preset');
  const retry = page.getByRole('button', { name: 'Retry signal path' });
  const blocks = focus.locator('[data-block]');
  const path = '**/api/v1/presets/rigs/' + second;
  try {
    await page.goto('/#rig');
    await expect(title).toHaveText('First path');
    await page.route(path, (route) =>
      route.fulfill({ status: 404, json: { error: 'Preset missing.' } }),
    );
    await playing.recall(second);
    await expect(retry).toBeVisible({ timeout: 20000 });
    await expect(blocks).toHaveCount(0);
    await expect(focus.getByText('Loading signal path…')).toHaveCount(0);
    await page.unroute(path);
    const wrong = await request.get('/api/v1/presets/rigs/' + first);
    await page.route(path, (route) => route.fulfill({ response: wrong }));
    await retry.click();
    await expect(
      page.getByText(/device returned a different preset/),
    ).toBeVisible();
    await expect(blocks).toHaveCount(0);
    await page.unroute(path);
    await retry.click();
    await expect(title).toHaveText('Second path');
    await expect(retry).toHaveCount(0);
    await expect(blocks.first()).toBeVisible();
    expect(writes).toEqual([]);
  } finally {
    await remove(request, [first, second]);
  }
});

test('mixed rig authoring: Focus waits for worker confirmation and follows a reversed switch', async ({
  page,
  request,
}) => {
  const first = await publish(request, echoRig('Before reversal'));
  const second = await publish(request, echoRig('Interrupted change'));
  const playing = await mockRig(page, request, first);
  const writes = audioWrites(page);
  await page.addInitScript(() =>
    localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus')),
  );
  const focus = page.getByRole('region', { name: 'Focus rig' });
  const title = page.getByTestId('active-preset');
  const pending = focus.getByText('Waiting for preset confirmation…');
  try {
    await page.goto('/#rig');
    await expect(title).toHaveText('Before reversal');
    const document = page.waitForResponse((res) =>
      res.url().endsWith('/api/v1/presets/rigs/' + second),
    );
    playing.requestPreset(second);
    await (await document).finished();
    await expect(pending).toBeVisible();
    // The last map stays in view, out of reach, until the next one is ready.
    await expect(focus.locator('[data-block]')).toHaveCount(1);
    await expect(focus.locator('[inert] [data-block]')).toHaveCount(1);
    await expect(
      focus.getByRole('button', { name: 'Save preset', disabled: false }),
    ).toHaveCount(0);
    await playing.recall(first);
    await expect(pending).toHaveCount(0);
    await expect(title).toHaveText('Before reversal');
    await expect(focus.locator('[data-block]').first()).toBeVisible();
    expect(writes).toEqual([]);
  } finally {
    await remove(request, [first, second]);
  }
});

test('mixed rig authoring: Focus Morph targets the selected scene without recalling another rig', async ({
  page,
  request,
}) => {
  const first = await publish(request, echoRig('Morph test'));
  await mockRig(page, request, first);
  const actions: RigAudioAction[] = [];
  await page.route('**/api/v1/morph', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/rig-audio', async (route) => {
    if (route.request().method() === 'POST')
      actions.push(route.request().postDataJSON().action);
    await route.fallback();
  });
  await page.addInitScript(() =>
    localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus')),
  );
  try {
    await page.goto('/#rig');
    await expect(page.getByTestId('active-preset')).toHaveText('Morph test');
    await page.getByRole('button', { name: 'Scenes · Clean' }).click();
    await page.getByRole('button', { name: /^Morph/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Morph' });
    await dialog.getByRole('button', { name: 'Toggle', exact: true }).click();
    await expect.poll(() => actions.length).toBe(1);
    expect(actions[0]).toMatchObject({
      kind: 'morph',
      command: { base: 'clean', target: 'lead', gesture: { kind: 'toggle' } },
    });
    await dialog.getByRole('button', { name: 'Base', exact: true }).click();
    await expect.poll(() => actions.length).toBe(2);
    expect(actions[1]).toMatchObject({
      kind: 'morph',
      command: { gesture: { kind: 'gate', down: false } },
    });
  } finally {
    await remove(request, [first]);
  }
});

test('mixed rig authoring: Focus does not replay a rejected scene change after the same preset reopens', async ({
  page,
  request,
}) => {
  const first = await publish(request, echoRig('Reopened song'));
  const playing = await mockRig(page, request, first);
  const writes: string[] = [];
  await page.route('**/api/v1/rig-audio', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    writes.push(route.request().postDataJSON().action.kind);
    await playing.recall(first);
    await route.fulfill({
      status: 409,
      json: { error: 'audio_state_conflict' },
    });
  });
  await page.addInitScript(() =>
    localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus')),
  );
  const focus = page.getByRole('region', { name: 'Focus rig' });
  try {
    await page.goto('/#rig');
    await expect(page.getByTestId('active-preset')).toHaveText('Reopened song');
    await focus.getByRole('button', { name: 'Scenes · Clean' }).click();
    await page.getByRole('button', { name: 'Scene 2: Lead' }).click();
    await expect(
      page.getByText(/Could not update the rig/).first(),
    ).toBeVisible();
    await expect(
      focus.getByRole('button', { name: 'Scenes · Clean' }),
    ).toBeVisible();
    expect(writes).toEqual(['scene']);
  } finally {
    await remove(request, [first]);
  }
});

test('mixed rig authoring: Focus plays a 12-effect, 10-scene show from Rig and Gig Mode', async ({
  page,
  request,
}, info) => {
  test.setTimeout(150000);
  page.setDefaultTimeout(15000);
  const name = 'Evening show';
  const spacingPreset = 'Dock spacing ' + randomUUID();
  const scenes = [
    'Opening',
    'Verse',
    'Lift',
    'Chorus',
    'Break',
    'Solo',
    'Quiet verse',
    'Last chorus',
    'Outro',
    'Final chord',
  ].map((name, index) => ({
    id: `cue-${index + 1}`,
    name,
    value: (100 - index * 5) / 100,
  }));
  const effects = (
    [
      ['Wah', 'wah'],
      ['Swell', 'swell'],
      ['Fuzz', 'fuzz'],
      ['Sustain', 'sustain'],
      ['Motion', 'motion'],
      ['Show Echo', 'echo'],
      ['Bloom', 'bloom'],
      ['Moment', 'moment'],
      ['Hold', 'hold'],
      ['Throw Echo', 'echo'],
      ['Outro Motion', 'motion'],
      ['Outro Bloom', 'bloom'],
    ] as const
  ).map(([name, plugin], index) => ({
    id: `fx-${index + 1}`,
    name,
    plugin,
  }));
  const document = manifest(name, scenes);
  document.oxidal.graph.nodes.splice(
    1,
    0,
    ...effects.map(({ id }) => ({
      id,
      kind: 'lv2',
      audioInputs: 1,
      audioOutputs: 1,
      instance: id,
      bypassed: false,
    })),
  );
  document.oxidal.graph.edges = document.oxidal.graph.nodes
    .slice(1)
    .map(({ id }, index) => ({
      from: { node: document.oxidal.graph.nodes[index]!.id, port: 0 },
      to: { node: id, port: 0 },
    }));
  Object.assign(document.oxidal, {
    lv2: effects.map(({ id, plugin }) => ({
      id,
      pluginUri: `urn:oxidal:plugin:${plugin}#mono`,
      controls: id === 'fx-6' ? { time: 375 } : {},
      assets: [],
      requiredFeatures: [],
    })),
  });
  Object.assign(document.extensions['urn:oxidal:authoring'], {
    labels: Object.fromEntries(effects.map(({ id, name }) => [id, name])),
  });
  const revision = await publish(request, document);

  try {
    // Reproduce a populated bank even when this test runs on a fresh device.
    await page.route('**/api/v1/presets/keep-ready', (route) =>
      route.fulfill({ json: { revisions: [revision] } }),
    );
    await mockRig(page, request, revision, [
      {
        target: { kind: 'lv2', node: 'fx-6', symbol: 'time' },
        label: 'Time',
        value: 375,
        minimum: 20,
        maximum: 4000,
        toggle: false,
        integer: true,
        logarithmic: false,
        display: '375 ms',
      },
    ]);
    const writes: RigAudioAction[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith('/api/v1/rig-audio'))
        writes.push(req.postDataJSON().action);
    });
    await page.addInitScript(() =>
      localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus')),
    );
    await page.goto('/#rig');
    const focus = page.getByRole('region', { name: 'Focus rig', exact: true });
    const title = page.getByTestId('active-preset');
    const button = (name: string) =>
      focus.getByRole('button', { name, exact: true });
    const cards = focus.locator('[data-block] > button');
    await expect(title).toHaveText(name);
    await expect(cards).toHaveCount(12);
    const originalSize = page.viewportSize()!;
    if (originalSize.width >= 1024) {
      const header = page.locator('[data-slot="focus-navigation"]');
      const presetNav = header.locator('[data-slot="focus-preset-nav"]');
      const logo = header.getByRole('button', { name: 'Library', exact: true });
      const tools = header.getByRole('button', { name: 'Menu', exact: true });
      const row = (await header.boundingBox())!;
      const preset = (await presetNav.boundingBox())!;
      const wordmark = (await logo.boundingBox())!;
      const settings = (await tools.boundingBox())!;
      expect(
        Math.abs(preset.x + preset.width / 2 - row.x - row.width / 2),
      ).toBeLessThan(2);
      expect(wordmark.x + wordmark.width).toBeLessThan(preset.x);
      expect(preset.x + preset.width).toBeLessThan(settings.x);
    }
    if (originalSize.width >= 768) {
      await page.setViewportSize({ width: 1001, height: 909 });
      const logo = page.locator(
        '[data-slot="focus-navigation"] img[alt="Oxidal"]',
      );
      const presetRow = page
        .locator('[data-slot="focus-navigation"] .focus-nav-group')
        .first();
      const sceneRow = button('Scenes · Opening');
      await expect
        .poll(async () => (await logo.boundingBox())?.y ?? 0)
        .toBeGreaterThanOrEqual(8);
      await expect
        .poll(async () => {
          const preset = await presetRow.boundingBox();
          const scene = await sceneRow.boundingBox();
          return preset && scene ? scene.y - (preset.y + preset.height) : -1;
        })
        .toBeGreaterThanOrEqual(2);
    }

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(button('Fit rig')).toBeInViewport({ ratio: 0.98 });
    await expect(focus.locator('[data-focus-toggle]')).toBeInViewport({
      ratio: 0.98,
    });
    await page.setViewportSize(originalSize);
    const wordmark = page.locator(
      '[data-slot="focus-navigation"] img[alt="Oxidal"]',
    );
    await expect(wordmark).toHaveAttribute('src', '/brand/wordmark.svg');
    await expect
      .poll(() => wordmark.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
    await button('Fit rig').click();
    for (const label of ['IN · Input levels', 'OUT · Output levels']) {
      await expect(button(label)).toBeInViewport({ ratio: 0.98 });
      await expect
        .poll(async () => (await button(label).boundingBox())?.width ?? 0)
        .toBeGreaterThan(30);
    }
    await cards.filter({ hasText: 'Show Echo' }).click();
    await button('Pin Show Echo').click();
    const header = page.locator('[data-slot="focus-navigation"]');
    await expect(header).toBeVisible();
    await expect(page.locator('[data-slot="floating-capsule"]')).toHaveCount(0);
    const nav = (name: string) =>
      header.getByRole('button', { name, exact: true });
    const desktop = (page.viewportSize()?.width ?? 0) >= 768;
    if (desktop) {
      const initial = (await button('Fit rig').getAttribute('title'))!;
      await button('Zoom in').click();
      await expect(button('Fit rig')).not.toHaveAttribute('title', initial);
    }
    const zoom = (await button('Fit rig').getAttribute('title'))!;
    const pinned = button('Unpin Show Echo');
    const search = page.getByRole('searchbox', { name: 'Search presets' });
    const toggleTool = async (name: string) => {
      await nav('Menu').click();
      await page.getByRole('menuitemcheckbox', { name, exact: true }).click();
    };
    const placeTool = async (name: string, placement: RegExp) => {
      await page
        .getByRole('button', { name: name + ': where to keep it' })
        .click();
      await page.getByRole('menuitem', { name: placement }).click();
    };
    await nav('Library').click();
    await expect(search).toBeVisible();
    await page.screenshot({
      scale: 'css',
      path: info.outputPath('focus-library.png'),
    });
    if (desktop) {
      // In Focus the preset title opens the Library itself, not a list.
      await page.getByRole('button', { name: /^Playing preset:/ }).click();
      await expect(
        page.getByRole('dialog', { name: 'Choose a preset' }),
      ).toHaveCount(0);
      await expect(search).toBeVisible();
      await toggleTool('Library');
    } else await page.keyboard.press('Escape');
    await expect(pinned).toBeVisible();
    await expect(button('Fit rig')).toHaveAttribute('title', zoom);
    await nav('Menu').click();
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Close Settings' }),
    ).toBeVisible();
    if (desktop) await page.mouse.click(20, 210);
    else await page.keyboard.press('Escape');
    await expect(pinned).toBeVisible();
    await expect(button('Fit rig')).toHaveAttribute('title', zoom);
    if (desktop) {
      await nav('Library').click();
      await search.fill(name);
      await page
        .getByRole('button', { name: 'Minimise the left dock' })
        .click();
      await page
        .getByRole('button', { name: 'Open Library', exact: true })
        .click();
      await expect(search).toHaveValue(name);
      await expect(
        page.getByRole('button', { name: 'Favourite ' + name }),
      ).toBeVisible();
      await page.screenshot({
        scale: 'css',
        path: info.outputPath('focus-docked.png'),
      });
      await page
        .getByRole('button', { name: 'Library: where to keep it' })
        .click();
      await page.getByRole('menuitem', { name: 'Close', exact: true }).click();
      await expect(search).toBeHidden();
      await toggleTool('Library');
      await placeTool('Library', /^Float/);
      const floating = page.getByRole('region', { name: 'Library, floating' });
      const create = floating.getByRole('button', {
        name: 'New preset',
        exact: true,
      });
      await create.click();
      const newPreset = page.getByRole('dialog', {
        name: 'New preset',
        exact: true,
      });
      await newPreset.getByLabel('Name').fill(spacingPreset);
      await newPreset
        .getByRole('button', { name: 'Create preset', exact: true })
        .click();
      const notice = floating
        .getByRole('status')
        .filter({ hasText: 'Created ' + spacingPreset });
      const play = notice.getByRole('button', { name: 'Play to edit…' });
      await expect(play).toBeVisible();
      const searchBox = floating.getByRole('searchbox', {
        name: 'Search presets',
      });
      const bounds = (await notice.boundingBox())!;
      expect(
        (await searchBox.boundingBox())!.y - bounds.y - bounds.height,
      ).toBeGreaterThanOrEqual(12);
      const beforeHover = await play.boundingBox();
      await play.hover();
      expect(await play.boundingBox()).toEqual(beforeHover);
      await notice.getByRole('button', { name: 'Keep in Library' }).click();
      const resize = floating.getByRole('button', { name: 'Resize Library' });
      const original = (await floating.boundingBox())!.width;
      await resize.focus();
      await resize.press('ArrowRight');
      await expect
        .poll(async () => (await floating.boundingBox())!.width)
        .toBeGreaterThan(original);
      await placeTool('Library', /^Dock bottom/);
      const bottom = page.getByRole('region', { name: 'Bottom dock' });
      await expect(bottom.getByRole('tab', { name: 'Library' })).toBeVisible();
      await toggleTool('Library');
      await toggleTool('Set list');
      await placeTool('Set list', /^Float/);
      const floatingSet = page.getByRole('region', {
        name: 'Set list, floating',
      });
      await toggleTool('Player');
      await expect(floatingSet).toBeVisible();
      await placeTool('Player', /^Dock bottom/);
      await expect(bottom.getByRole('tab', { name: 'Player' })).toBeVisible();
      const editor = focus.getByRole('region', { name: 'Pinned Show Echo' });
      await expect(editor).toBeVisible();
      const box = (await editor.boundingBox())!;
      expect(box.y + box.height).toBeLessThan((await bottom.boundingBox())!.y);
      await toggleTool('Player');
      await expect(bottom).toBeHidden();
      await toggleTool('Player');
      await expect(bottom.getByRole('tab', { name: 'Player' })).toBeVisible();
      await expect(floatingSet).toBeVisible();
      await toggleTool('Player');
      await toggleTool('Set list');
      await expect(button('Fit rig')).toHaveAttribute('title', zoom);
    }
    await page.screenshot({
      scale: 'css',
      path: info.outputPath('focus-return.png'),
    });
    await button('Scenes · Opening').click();
    await expect(
      focus.getByRole('button', { name: /^Scene \d+: / }),
    ).toHaveCount(10);
    await button('Scene 10: Final chord').click();
    await expect(button('Scenes · Final chord')).toBeVisible();

    const unpin = button('Unpin Show Echo');
    const reopen = button('Show pinned Show Echo');
    await expect(unpin.or(reopen).first()).toBeVisible();
    if (await reopen.isVisible()) await reopen.click();
    await expect(unpin).toBeVisible();
    await expect(
      focus.getByRole('slider', { name: 'Show Echo Time', exact: true }),
    ).toHaveAttribute('aria-valuenow', '375');

    const leftDock = page.getByRole('region', {
      name: 'Left dock',
      exact: true,
    });
    if (desktop) {
      await toggleTool('Set list');
      await placeTool('Set list', /^Dock left/);
      await expect(leftDock).toBeVisible();
    }
    await page.getByRole('button', { name: 'Gig Mode', exact: true }).click();
    const gig = page.getByRole('region', { name: 'Gig Mode', exact: true });
    const playing = gig.getByRole('heading', { level: 1 });
    await expect(playing).toHaveText('Final chord');
    const pads = gig.locator('.gig-pads button');
    await expect(pads).toHaveCount(10);
    if (desktop) {
      await expect(leftDock).toBeHidden();
      await page.setViewportSize({ width: 844, height: 390 });
    }
    // Every scene can be reached, also on a phone on its side.
    for (const pad of await pads.all()) await pad.click({ trial: true });
    if (desktop) await page.setViewportSize(originalSize);
    await page.screenshot({
      scale: 'css',
      path: info.outputPath('focus-gig.png'),
    });
    await pads.filter({ hasText: 'Verse' }).first().click();
    await expect(playing).toHaveText('Verse');
    // The master level is one tap away and leaves the scene alone.
    await gig.getByRole('button', { name: 'Sound', exact: true }).click();
    const sound = page.getByRole('dialog', { name: 'Sound', exact: true });
    await expect(sound.getByRole('button', { name: 'Mute' })).toBeVisible();
    // The room's EQ opens over Gig Mode, which hides the docks.
    await sound.getByRole('button', { name: 'Venue EQ' }).click();
    const room = page.getByRole('dialog', { name: 'Venue EQ', exact: true });
    await expect(
      room.getByRole('button', { name: 'Raise Gain' }),
    ).toBeInViewport();
    await room.getByRole('button', { name: 'Close Venue EQ' }).click();
    await expect(room).toHaveCount(0);
    await expect(playing).toHaveText('Verse');
    await gig.getByRole('button', { name: 'Rig', exact: true }).click();
    if (desktop) await expect(leftDock).toBeVisible();
    await expect(button('Scenes · Verse')).toBeVisible();
    await expect(button('Fit rig')).toHaveAttribute('title', zoom);
    await expect(title).toHaveText(name);
    await expect(cards).toHaveCount(12);
    expect(writes).toMatchObject([
      { kind: 'scene', command: { scene: 'cue-10', expected_revision: 1 } },
      { kind: 'scene', command: { scene: 'cue-2', expected_revision: 2 } },
    ]);
  } finally {
    await remove(request, [
      revision,
      ...(await current(request, [spacingPreset])),
    ]);
  }
});

test('Focus moves a scene-mix block by its grip and reports the unsaved routing edit', async ({
  page,
  request,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'Desktop pointer');
  test.setTimeout(90000);
  const name = 'Scene-mix drag check';
  const factoryPlugins = JSON.parse(
    readFileSync(
      new URL('../src/fixtures/factory-lv2.json', import.meta.url),
      'utf8',
    ),
  ) as Lv2Plugin[];
  const effect = (kind: 'echo' | 'bloom', name: string) => {
    const plugin = factoryPlugins.find(
      (p) => p.uri === `urn:oxidal:plugin:${kind}#stereo`,
    )!;
    return { ...lv2Effect(plugin), name };
  };
  const bloom = effect('bloom', 'Branch Bloom');
  const delay = effect('echo', 'Branch Delay');
  const created = buildRoute(
    randomUUID(),
    name,
    [
      {
        kind: 'split',
        split: 'split',
        merge: 'merge',
        gains: [0, 1],
        branches: [[effect('echo', 'Other Delay')], [bloom, delay]],
      },
    ],
    'profile',
  );
  const preset = JSON.parse(created.manifest_json) as RigDocument['manifest'];
  const graph = preset.oxidal!.graph;
  const output = graph.nodes.find(({ kind }) => kind === 'output')!;
  const returns = graph.edges.filter(({ to }) => to.node === output.id);
  graph.edges = graph.edges.filter(({ to }) => to.node !== output.id);
  for (const edge of returns) {
    const id = 'scene-level-' + edge.to.port;
    graph.nodes.push({
      id,
      kind: 'gain',
      audioInputs: 1,
      audioOutputs: 1,
      inputGains: [1],
    });
    graph.edges.push(
      { from: edge.from, to: { node: id, port: 0 } },
      { from: { node: id, port: 0 }, to: edge.to },
    );
  }
  preset.requiredExtensions.push('urn:oxidal:gain:1');
  preset.extensions['urn:oxidal:gain:1'] = {};
  const scenes = [
    {
      id: 'verse',
      name: 'Verse',
      gains: [
        { node: 'scene-level-0', port: 0, value: 1 },
        { node: 'scene-level-1', port: 0, value: 1 },
      ],
    },
  ];
  writeScenes(preset, { fade_ms: 15, scenes });
  const revision = await publish(request, preset);
  const playing = await mockRig(page, request, revision);
  const working = new Set<string>();
  await page.route('**/api/v1/plugins/lv2?*', (route) =>
    route.fulfill({ json: { sample_rate: 48000, plugins: [bloom.plugin] } }),
  );
  try {
    await page.addInitScript(() =>
      localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus')),
    );
    await page.goto('/#rig');
    const focus = page.getByRole('region', { name: 'Focus rig', exact: true });
    const unsaved = page.getByRole('status', {
      name: 'Unsaved preset changes',
    });
    const card = focus
      .locator('[data-block] > button')
      .filter({ hasText: 'Branch Bloom' });
    await expect(card).toBeVisible();
    await expect(unsaved).toHaveCount(0);
    // Verse is silent on the first path, so that path steps back.
    const silent = focus
      .locator('[data-block]')
      .filter({ hasText: 'Other Delay' });
    await expect(silent).toHaveAttribute('data-resting');
    await expect(card.locator('..')).not.toHaveAttribute('data-resting');
    await expect(
      focus.locator('path[data-edge-from][data-in-scene]'),
    ).not.toHaveCount(0);
    await expect(
      focus.locator('path[data-edge-from][data-resting]'),
    ).toHaveCount(2);
    // Tree marks the same path.
    await page.getByRole('button', { name: 'Tree', exact: true }).click();
    await expect(
      focus.locator('[data-node][data-resting]').filter({
        hasText: 'Other Delay',
      }),
    ).toBeVisible();
    await expect(focus.locator('[data-node][data-resting]')).toHaveCount(1);
    await expect(focus.locator('[data-scene-plays]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await expect(card).toBeVisible();
    await focus.getByRole('button', { name: 'Fit rig', exact: true }).click();
    await card.click({ trial: true });
    const bounds = (await card.boundingBox())!;
    await page.mouse.move(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2 + 32,
      { steps: 12 },
    );
    await page.mouse.up();
    await expect
      .poll(async () => Math.round((await card.boundingBox())!.y - bounds.y))
      .toBe(32);
    expect(playing()).toBe(revision);
    await expect(unsaved).toHaveCount(0);

    await card.click();
    const grip = card.locator('..').locator('[data-reorder]');
    await expect(grip).toHaveCSS('opacity', '1');
    // Following the selected block can still be animating the canvas.
    await grip.click({ trial: true });
    const target = focus.getByRole('button', {
      name: 'Add or split on path 2 at position 3',
    });
    const sameCanvas = await focus
      .locator('[data-slot="chain-canvas"]')
      .elementHandle();
    const fit = focus.getByRole('button', { name: 'Fit rig', exact: true });
    const zoom = await fit.getAttribute('title');
    const wires = () =>
      focus
        .locator('path[data-edge-from]')
        .evaluateAll((paths) => paths.map((path) => path.getAttribute('d')));
    const beforeWires = await wires();
    const beforeCard = await card.boundingBox();
    const from = (await grip.boundingBox())!;
    const to = (await target.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
      steps: 12,
    });
    const ghost = focus.locator('[data-slot="chain-drag-preview"]');
    await expect(ghost).toContainText('Branch Bloom');
    await expect(ghost).toContainText('Release to move here');
    expect(await card.boundingBox()).toEqual(beforeCard);
    expect(await wires()).toEqual(beforeWires);
    await page.mouse.up();

    await expect.poll(playing).not.toBe(revision);
    await expect(ghost).toHaveCount(0);
    expect(await sameCanvas?.evaluate((canvas) => canvas.isConnected)).toBe(
      true,
    );
    await expect(fit).toHaveAttribute('title', zoom!);
    working.add(playing());
    await expect(unsaved).toBeVisible();
    const edited = (await (
      await request.get('/api/v1/presets/rigs/' + playing())
    ).json()) as RigDocument;
    expect(routeSpot(sceneMixRoute(edited.manifest), bloom.id)?.index).toBe(1);
    const neighbour = focus
      .locator('[data-block] > button')
      .filter({ hasText: 'Branch Delay' });
    await expect
      .poll(async () =>
        Math.abs(
          (await card.boundingBox())!.y - (await neighbour.boundingBox())!.y,
        ),
      )
      .toBeLessThan(1);
    expect(readScenes(edited.manifest)).toMatchObject({
      scenes,
      initial_scene: 'verse',
    });
    await focus
      .getByRole('button', { name: 'Fold controls', exact: true })
      .click();
    await expect(unsaved).toBeVisible();

    await playing.recall(revision);
    await page.reload();
    await expect(card).toBeVisible();
    await expect(unsaved).toHaveCount(0);
    const beforeAdd = await focus
      .locator('[data-slot="chain-canvas"]')
      .elementHandle();
    const addZoom = await fit.getAttribute('title');
    await target.click();
    const add = page.getByRole('dialog', { name: 'Add a block', exact: true });
    await add.getByRole('button', { name: /^Effect / }).click();
    const effects = page.getByRole('dialog', {
      name: 'Add an effect',
      exact: true,
    });
    const search = effects.getByRole('searchbox', { name: 'Find an effect' });
    await search.focus();
    await expect(search).toHaveCSS('outline-style', 'none');
    await expect(search.locator('..')).toHaveCSS('outline-style', 'solid');
    await effects
      .getByRole('button', { name: 'Add ' + bloom.plugin.name, exact: true })
      .click();
    await expect.poll(playing).not.toBe(revision);
    working.add(playing());
    await expect(unsaved).toBeVisible();
    const added = (await (
      await request.get('/api/v1/presets/rigs/' + playing())
    ).json()) as RigDocument;
    expect(added.manifest.oxidal!.lv2).toHaveLength(4);
    await expect(focus.locator('[data-slot="unsaved-block"]')).toHaveCount(1);
    await expect(card.locator('[data-slot="unsaved-block"]')).toHaveCount(0);
    expect(await beforeAdd?.evaluate((canvas) => canvas.isConnected)).toBe(
      true,
    );
    await expect(fit).toHaveAttribute('title', addZoom!);
  } finally {
    await remove(request, [...new Set([playing(), ...working, revision])]);
  }
});

test('mixed rig authoring: Focus keeps the next insertion clear of the first editor', async ({
  page,
  request,
}) => {
  if ((page.viewportSize()?.width ?? 0) >= 768)
    await page.setViewportSize({ width: 1280, height: 720 });
  const created = buildRoute(randomUUID(), 'First effect', [], 'profile');
  const revision = await publish(request, JSON.parse(created.manifest_json));
  const playing = await mockRig(page, request, revision);
  const plugins = JSON.parse(
    readFileSync(
      new URL('../src/fixtures/factory-lv2.json', import.meta.url),
      'utf8',
    ),
  ) as Lv2Plugin[];
  await page.route('**/api/v1/plugins/lv2?*', (route) =>
    route.fulfill({
      json: {
        sample_rate: 48000,
        plugins: plugins.filter(
          (p) => p.uri === 'urn:oxidal:plugin:bloom#stereo',
        ),
      },
    }),
  );
  try {
    await page.addInitScript(() => {
      localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus'));
      localStorage.setItem('oxidal.rig.chain-view.2', JSON.stringify('map'));
    });
    await page.goto('/#rig');
    const button = (name: string | RegExp) =>
      page.getByRole('button', { name, exact: typeof name === 'string' });
    await button('Add or split at position 1').click();
    await button(/^Effect Pitch/).click();
    await button(/^Add Oxidal Bloom/).click();
    const editor = page.getByRole('region', { name: /Bloom.* editor/ });
    await expect(editor).toBeVisible();
    const next = button('Add or split at position 2');
    await expect(next).toBeVisible();
    await expect
      .poll(
        async () => {
          const r = (await next.boundingBox())!;
          return (await editor.boundingBox())!.y - r.y - r.height;
        },
        { timeout: 3000 },
      )
      .toBeGreaterThanOrEqual(8);
    await next.click();
    await expect(
      page.getByRole('dialog', { name: 'Add a block' }),
    ).toBeVisible();
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width: 1191, height: 909 });
      for (const name of ['Set list', 'Venue EQ']) {
        await button('Menu').click();
        await page.getByRole('menuitemcheckbox', { name, exact: true }).click();
      }
      const left = page.getByRole('region', { name: 'Left dock', exact: true });
      const right = page.getByRole('region', {
        name: 'Right dock',
        exact: true,
      });
      await expect(left).toBeVisible();
      await expect(right).toBeVisible();
      await button('Fit rig').click();
      await page.getByRole('application').evaluate(async (el) => {
        await new Promise(requestAnimationFrame);
        await Promise.allSettled(
          el
            .getAnimations({ subtree: true })
            .filter((a) => a instanceof CSSTransition)
            .map((a) => a.finished),
        );
      });
      await expect
        .poll(async () => {
          const [a, b, input, output] = await Promise.all(
            [
              left,
              right,
              button('IN · Input levels'),
              button('OUT · Output levels'),
            ].map((item) => item.boundingBox()),
          );
          return Math.min(
            input!.x - a!.x - a!.width,
            b!.x - output!.x - output!.width,
          );
        })
        .toBeGreaterThanOrEqual(8);
      await button('OUT · Output levels').click();
      const panel = page.locator('.focus-inspector:visible');
      await expect(panel.locator('.boost-button')).toBeVisible();
      const bounds = await panel.boundingBox();
      for (const [name, key] of [
        ['Left dock size', 'ArrowRight'],
        ['Right dock size', 'ArrowLeft'],
      ] as const) {
        const grip = page.getByRole('separator', { name });
        const dock = name === 'Left dock size' ? left : right;
        const handle = (await grip.boundingBox())!;
        const x = handle.x + handle.width / 2;
        const y = handle.y + handle.height / 2;
        const direction = key === 'ArrowRight' ? 1 : -1;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + direction * 288, y, { steps: 8 });
        await page.mouse.up();
        expect((await dock.boundingBox())!.width).toBeGreaterThan(1191 / 2);
        expect(await panel.boundingBox()).toEqual(bounds);
        const back = key === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight';
        for (let n = 0; n < 12; n++) await grip.press(back);
      }
      expect(await panel.boundingBox()).toEqual(bounds);
      const exposed = () =>
        panel.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(r.right - 8, r.top + 22),
          );
        });
      // The panel fits between the side tools. A wider one covers its edge.
      expect(await exposed()).toBe(true);
      const grip = page.getByRole('separator', { name: 'Right dock size' });
      for (let n = 0; n < 4; n++) await grip.press('ArrowLeft');
      await expect.poll(exposed).toBe(false);
      // The centre can land on Scenes with Linux fonts. Click the exposed
      // header itself, between the docks and outside its action buttons.
      const header = panel.locator('.focus-grip');
      const position = await header.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        for (let x = 1; x < rect.width; x++) {
          const hit = document.elementFromPoint(rect.left + x, rect.top + 5);
          if (hit === el || (hit?.tagName === 'B' && el.contains(hit)))
            return { x, y: 5 };
        }
        throw new Error('Output header is covered');
      });
      await header.click({ position });
      await expect(panel.locator('.boost-button')).toBeVisible();
      await expect.poll(exposed).toBe(true);
      await right.getByRole('tab', { name: 'Venue EQ' }).click();
      expect(await exposed()).toBe(false);
      for (let n = 0; n < 4; n++) await grip.press('ArrowRight');
      await expect.poll(() => panel.boundingBox()).toEqual(bounds);
      expect(
        await panel.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);

      await button('Menu').click();
      await page
        .getByRole('menuitemcheckbox', { name: 'Player', exact: true })
        .click();
      await button('Open full player').click();
      await button('Player: where to keep it').click();
      await page
        .getByRole('menuitem', { name: 'Dock bottom', exact: true })
        .click();
      await right.getByRole('tab', { name: 'Venue EQ' }).click();
      const bottom = page.getByRole('region', { name: 'Bottom dock' });
      // Both side tools can cover the ends of the bottom bar.
      await bottom.click({
        position: { x: (await bottom.boundingBox())!.width / 2, y: 16 },
      });
      await button('Compact player').click({ timeout: 3000 });
      await button('Open full player').click({ timeout: 3000 });
      await button('Player: where to keep it').click({ timeout: 3000 });
      await page.getByRole('menuitem', { name: 'Float', exact: true }).click();
      await expect(
        page
          .getByRole('region', { name: 'Player, floating' })
          .getByRole('button', { name: 'Compact player' }),
      ).toBeVisible();
    }
  } finally {
    await remove(request, [...new Set([playing(), revision])]);
  }
});

test('mixed rig authoring: Focus rig health opens on demand without leaving the rig', async ({
  page,
  request,
}) => {
  const first = await publish(request, echoRig('Health test'));
  await mockRig(page, request, first);
  await page.addInitScript(() =>
    localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus')),
  );
  let reads = 0;
  await page.route('**/api/v1/monitor/history', (route) => {
    reads++;
    return route.fulfill({
      json: {
        records: [],
        interval_seconds: 5,
        storage_limit_bytes: 500000000,
        skipped_records: 0,
        dropped_samples: 0,
        storage_error: false,
      },
    });
  });
  try {
    await page.goto('/#rig');
    await expect(page.getByTestId('active-preset')).toHaveText('Health test');
    const health = page.locator('[data-slot=health-status]');
    if (!(await health.isVisible()))
      await page
        .getByRole('button', { name: 'Preset actions', exact: true })
        .click();
    await health.click();
    expect(reads).toBe(0);
    await page.getByRole('button', { name: 'Rig health', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Rig health' });
    await expect(dialog).toBeVisible();
    await expect.poll(() => reads).toBeGreaterThan(0);
    await dialog.getByRole('button', { name: 'Close rig health' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('active-preset')).toHaveText('Health test');
  } finally {
    await remove(request, [first]);
  }
});

test('mixed rig authoring: Focus compare scenes leaves the playing scene unchanged', async ({
  page,
  request,
}) => {
  const first = await publish(request, echoRig('Compare test'));
  await mockRig(page, request, first);
  await page.addInitScript(() =>
    localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus')),
  );
  try {
    await page.goto('/#rig');
    await expect(page.getByTestId('active-preset')).toHaveText('Compare test');
    const desktop = page.viewportSize()!.width >= 1024;
    if (desktop) {
      await page.setViewportSize({ width: 1420, height: 900 });
      await page.getByRole('button', { name: 'Library', exact: true }).click();
      await expect(
        page.getByRole('combobox', { name: 'Library section' }),
      ).toBeVisible();
    }
    await page.getByRole('button', { name: 'Scenes · Clean' }).click();
    // The tools show without opening a menu first.
    const compare = page
      .getByRole('group', { name: 'Scene tools' })
      .getByRole('button', { name: 'Compare scenes' });
    await compare.click();
    const dialog = page.getByRole('dialog', { name: 'Compare scenes' });
    await expect(dialog.getByText('1 difference')).toBeVisible();
    await dialog.getByRole('combobox', { name: 'First scene' }).click();
    await page.getByRole('option', { name: 'Lead' }).click();
    await expect(
      dialog.getByRole('combobox', { name: 'Second scene' }),
    ).toContainText('Clean');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(compare).toBeFocused();
    if (desktop) {
      await page
        .getByRole('button', { name: /^Morph/ })
        .click({ timeout: 3000 });
      await expect(page.getByRole('dialog', { name: 'Morph' })).toBeVisible();
      await page.keyboard.press('Escape');
      // The panel keeps clear of an open dock, and goes back to the middle.
      const editor = page.locator('.focus-inspector:visible');
      const dock = page.getByRole('region', { name: 'Left dock', exact: true });
      const beside = (await editor.boundingBox())!;
      const edge = (await dock.boundingBox())!;
      expect(beside.x).toBeGreaterThanOrEqual(edge.x + edge.width);
      await page
        .getByRole('button', { name: 'Minimise the left dock' })
        .click();
      await expect(
        page.getByRole('button', { name: 'Open Library', exact: true }),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const { x, width } = (await editor.boundingBox())!;
          return Math.abs(x + width / 2 - page.viewportSize()!.width / 2);
        })
        .toBeLessThan(2);
    }
    await expect(
      page.getByRole('button', { name: 'Scenes · Clean' }),
    ).toBeAttached();
  } finally {
    await remove(request, [first]);
  }
});

test('mixed rig authoring: Focus rails and Zen restore the folded library', async ({
  page,
  request,
}) => {
  const first = await publish(request, echoRig('Rails test'));
  try {
    await mockRig(page, request, first);
    await page.addInitScript(() =>
      localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus')),
    );
    await page.goto('/#rig');
    await expect(page.getByTestId('active-preset')).toHaveText('Rails test');
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    const zen = button('Zen mode');
    const desktop = page.viewportSize()!.width >= 1024;
    if (desktop) {
      await button('Library').click();
      await button('Minimise the left dock').click();
      await expect(button('Open Library')).toBeVisible();
    }
    await zen.click();
    await expect(zen).toHaveAttribute('aria-pressed', 'true');
    await expect(button('Open Library')).toBeHidden();
    await expect(
      page.getByRole('button', { name: /^Scenes( · |$)/ }),
    ).toBeVisible();
    await expect(page.locator('.focus-inspector:visible')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(zen).toHaveAttribute('aria-pressed', 'false');
    if (desktop) {
      await button('Open Library').click();
      const section = page.getByRole('combobox', { name: 'Library section' });
      await expect(section).toBeVisible();
      await page.keyboard.press('Shift+z');
      await expect(section).toBeHidden();
      await zen.click();
      await expect(section).toBeVisible();
    }
  } finally {
    await remove(request, [first]);
  }
});
