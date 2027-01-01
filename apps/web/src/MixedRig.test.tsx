// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { resetNotices, useNotices } from '@oxidal/design-system/notices';

import {
  installedLv2,
  keepReady,
  libraryCatalog,
  type Lv2Plugin,
  monitoring,
  publishRig,
  rigAudioCommand,
  rigAudioState,
  type RigControl,
  type RigDocument,
  rigDocument,
  rigLibrary,
  sceneDraft,
  sceneNotes,
  type SharedSceneDraft,
} from './api';
import { useMixedRigSession } from './features/rig/useMixedRigSession';
import { MixedRig } from './MixedRig';
import { setPerform } from './performState';
import { playScenes } from './presetChoices';
import { chainLanes } from './rigChain';
import { lv2Effect, serialRig } from './rigDraft';
import { buildRoute } from './rigRoute';
import { OPEN_SCREEN_EVENT } from './screenNavigation';
// Mute/Protect have their own tests; the Rig header only places them.
// Phone layout is switched per test; most tests use the wide layout.
let narrow = false;
vi.mock('./lib/useNarrow', () => ({ useNarrow: () => narrow }));
vi.mock('./features/stage/StageControls', () => ({
  StageControls: () => null,
}));
vi.mock('./api', () => ({
  sceneNotes: vi.fn(async () => ({
    revision: 'old',
    notes: { clean: 'Intro' },
  })),
  setOrder: async () => ({ revision: 'one', entries: [] }),
  guitarProfiles: async () => null,
  monitoring: vi.fn(async () => null),
  midiMap: async () => ({ bank_profiles: [] }),
  keepReady: vi.fn(async () => ({ revisions: [] })),
  rigAudioState: vi.fn(),
  rigAudioCommand: vi.fn(),
  rigDocument: vi.fn(),
  publishRig: vi.fn(),
  installedLv2: vi.fn(),
  rigLibrary: vi.fn(),
  libraryCatalog: vi.fn(),
  sceneBlends: vi.fn(async () => null),
  sceneDraft: vi.fn(async () => null),
}));
vi.mock('./presetChoices', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./presetChoices')>()),
  playScenes: vi.fn(),
}));
// The picker has its own tests; here it only needs to render.
vi.mock('./RigPresetSelector', () => ({ RigPresetSelector: () => null }));
vi.mock('./GuitarSettings', () => ({
  GuitarPicker: () => null,
  GuitarLane: () => null,
}));
vi.mock('./ModelPicker', () => ({
  ModelPicker: ({ name }: { name: string }) => (
    <div data-testid="model-picker">{name}</div>
  ),
}));
vi.mock('./AssetArtwork', () => ({
  ArtworkDeck: ({ id }: { id: string }) => (
    <div data-testid="model-artwork">{id}</div>
  ),
}));
vi.mock('./LiveEq', () => ({ LiveEq: () => null }));
vi.mock('./SceneMidi', () => ({ SceneMidi: () => null }));
beforeEach(() => {
  sessionStorage.clear();
  // These tests cover the phone-size block sheet; the wide screen's block box has its own tests.
  window.matchMedia = ((query: string) => ({
    matches: query.includes('max-width: 47.99rem'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
});
afterEach(() => {
  setPerform({ on: false, mode: 'play' });
  cleanup();
  sessionStorage.clear();
  vi.resetAllMocks();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});
/** The block box's full control list: every control, models and the plugin panel. */
async function openAllControls() {
  fireEvent.click(await screen.findByRole('button', { name: /^All controls/ }));
}
/** Close the sheet or dialog on top so the chain can be pressed again. */
function closeTop() {
  const dialogs = screen.queryAllByRole('dialog');
  const top = dialogs.at(-1);
  if (top) fireEvent.keyDown(top, { key: 'Escape' });
}
/** A gain of one half, in dB. */
const HALF_DB = 20 * Math.log10(0.5);
/** Types a path's level in dB and presses Enter. */
async function typeLevel(path: number, db: string) {
  const row = await screen.findByRole('group', { name: `Path ${path} mix` });
  fireEvent.click(within(row).getByRole('button', { name: /dB$|^Off$/ }));
  const box = within(row).getByLabelText('Value in dB');
  fireEvent.change(box, { target: { value: db } });
  fireEvent.keyDown(box, { key: 'Enter' });
}
/** The block box's routing: split, paths, move and remove. */
async function openRouting() {
  fireEvent.click(await screen.findByRole('button', { name: 'Routing…' }));
}

function setup(
  origin: 'mine' | 'oxidal_example' | 'tone3000' = 'mine',
  prepared: Array<{
    revision: string;
    name: string;
    modified: boolean;
    error: string | null;
    rendering?: boolean;
    tail?: boolean;
  }> = [],
  withScenes = false,
  withRoutingNodes = false,
  stateOverride: Record<string, unknown> = {},
  onAudioSetup = () => {},
  focus = false,
) {
  const controls = [
    ['outputLevel', 'Output', '0 dB', false],
    ['gateEnabled', 'Gate enabled', 'Off', true],
    ['pitchSemitones', 'Pitch', '-12 st', false],
    ['alignOffset', 'Alignment offset', '0 ms', false],
  ].map(([parameter, label, display, toggle]) => ({
    target: { kind: 'native', node: 'amp', parameter },
    label,
    display,
    toggle,
    value: 0,
    minimum: 0,
    maximum: 1,
    integer: false,
    logarithmic: false,
  }));
  const state = {
    phase: 'running',
    session: 'daemon',
    revision: 2,
    configured: { revision: 'rig' },
    control: {
      session: 'audio',
      source_revision: 'rig',
      revision: 3,
      controls,
      eq: [],
      slots: [{ node: 'amp', slots: [] }],
      prepared,
    },
    ...stateOverride,
  } as unknown as Awaited<ReturnType<typeof rigAudioState>>;
  vi.mocked(rigAudioState).mockResolvedValue(state);
  vi.mocked(rigAudioCommand).mockResolvedValue(state);
  vi.mocked(rigDocument).mockImplementation(
    async (revision) =>
      ({
        revision,
        manifest: {
          name: 'Test rig',
          extensions: {
            ...(origin === 'mine' && !withRoutingNodes
              ? {}
              : {
                  'urn:oxidal:authoring': {
                    ...(origin === 'mine' ? {} : { origin }),
                    ...(withRoutingNodes
                      ? {
                          labels: {
                            'merge-left': 'Merge · L',
                            'merge-right': 'Merge · R',
                          },
                        }
                      : {}),
                  },
                }),
            ...(withScenes
              ? {
                  'urn:oxidal:scenes:1': {
                    fade_ms: 15,
                    branches: [{ id: 'amp', name: 'Amp', gains: [] }],
                    scenes: [],
                  },
                }
              : {}),
          },
          resources: [],
          tone3000: { instances: [{ id: 'native' }] },
          oxidal: {
            lv2: [],
            graph: {
              nodes: [
                { id: 'amp', kind: 'tone3000', instance: 'native' },
                ...(withRoutingNodes
                  ? [
                      { id: 'split-left', kind: 'split' },
                      { id: 'merge-left', kind: 'merge', inputGains: [1, 1] },
                      { id: 'merge-right', kind: 'merge', inputGains: [1, 1] },
                      { id: 'lane-gain', kind: 'gain', inputGains: [1] },
                    ]
                  : []),
              ],
            },
          },
        },
      }) as unknown as Awaited<ReturnType<typeof rigDocument>>,
  );
  render(
    <MixedRig
      focus={focus}
      connected
      onPlaying={() => {}}
      onPresent={() => {}}
      otherPlaying={false}
      onAudioSetup={onAudioSetup}
    />,
  );
  return state;
}
it('shows a dropped rig poll on the Focus canvas and clears it on recovery', async () => {
  const state = setup('mine', [], false, false, {}, vi.fn(), true);
  const canvas = await screen.findByRole('region', { name: 'Focus rig' });
  vi.mocked(rigAudioState).mockRejectedValue(new TypeError('Failed to fetch'));
  const warning = await within(canvas).findByText(
    'Connection lost · Reconnecting…',
    {},
    { timeout: 2500 },
  );
  expect(warning.closest('[role="status"]')).toBeTruthy();
  expect(screen.queryByText(/Could not read the rig/)).toBeNull();
  expect(canvas.querySelector('[data-rig-switching]')).toBeNull();
  vi.mocked(rigAudioState).mockResolvedValue(state);
  await waitFor(() => expect(warning).not.toBeInTheDocument(), {
    timeout: 2500,
  });
});

it('keeps other rig read errors visible in Focus', async () => {
  setup('mine', [], false, false, {}, vi.fn(), true);
  await screen.findByRole('region', { name: 'Focus rig' });
  vi.mocked(rigAudioState).mockRejectedValue(new Error('Incompatible state'));
  expect(
    await screen.findByText(
      /Could not read the rig.*do not match/,
      {},
      { timeout: 2500 },
    ),
  ).toBeVisible();
});

it('keeps a Focus loader error readable without suggesting an unrelated buffer change', async () => {
  const error =
    'Native instance native-example: native load failed or runtime exceeded bounds';
  const state = setup(
    'mine',
    [],
    false,
    false,
    { phase: 'failed', error },
    vi.fn(),
    true,
  );
  const recovery = await screen.findByRole('region', {
    name: 'Audio recovery',
  });
  expect(recovery).toHaveTextContent('NAM captures and cab IRs');
  expect(recovery).not.toHaveTextContent('Increase the audio buffer');
  expect(within(recovery).getByText(error)).not.toBeVisible();
  fireEvent.click(within(recovery).getByText('Technical details'));
  expect(within(recovery).getByText(error)).toBeVisible();
  expect(rigAudioCommand).not.toHaveBeenCalled();
  fireEvent.click(
    within(recovery).getByRole('button', { name: 'Retry audio' }),
  );
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(state, { kind: 'restart' }),
  );
});
it('keeps a failed extreme rig open and offers buffer recovery without retrying automatically', async () => {
  const audioSettings = vi.fn();
  const state = setup(
    'oxidal_example',
    [],
    true,
    false,
    {
      phase: 'failed',
      error: 'Audio processing deadline missed',
      configured: {
        revision: 'rig',
        stream: { output: { period_frames: 128 } },
      },
    },
    audioSettings,
  );
  expect(
    await screen.findByRole('region', { name: 'Sounding mixed rig' }),
  ).toBeVisible();
  const recovery = await screen.findByRole('status', {
    name: 'Audio recovery',
  });
  expect(recovery).toHaveTextContent('Audio stopped; the rig is still open');
  expect(recovery).toHaveTextContent(
    'Increase the audio buffer from 128 to 256 frames or higher.',
  );
  expect(rigAudioCommand).not.toHaveBeenCalled();
  fireEvent.click(
    within(recovery).getByRole('button', { name: 'Audio settings' }),
  );
  expect(audioSettings).toHaveBeenCalledOnce();
  fireEvent.click(
    within(recovery).getByRole('button', { name: 'Retry audio' }),
  );
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(state, { kind: 'restart' }),
  );
});
it('keeps gapless-ready presets on the chain bar, distinct from scenes', async () => {
  setup('mine', [
    {
      revision: 'other',
      name: 'Other rig',
      modified: false,
      error: null,
      rendering: false,
      tail: false,
    },
  ]);
  const loaded = await screen.findByRole('button', { name: /2 loaded/ });
  fireEvent.click(loaded);
  const list = within(
    await screen.findByRole('dialog', { name: 'Loaded presets' }),
  );
  expect(list.getAllByRole('listitem')).toHaveLength(2);
  expect(
    list.getByRole('button', { name: /Test rig/, current: true }),
  ).toBeDisabled();
  expect(list.getByRole('button', { name: /Other rig/ })).toBeEnabled();
});
it('keeps loaded presets in bank order with their slots and opens the bank', async () => {
  vi.mocked(keepReady).mockResolvedValue({
    revisions: ['first', 'not-loaded', 'rig'],
  });
  const alternative = (revision: string, name: string) => ({
    revision,
    name,
    modified: false,
    error: null,
  });
  setup('mine', [
    alternative('extra', 'Extra rig'),
    alternative('first', 'First rig'),
  ]);
  fireEvent.click(await screen.findByRole('button', { name: /3 loaded/ }));
  const list = within(
    await screen.findByRole('dialog', { name: 'Loaded presets' }),
  );
  const rows = () =>
    list.getAllByRole('listitem').map((row) => row.textContent);
  await waitFor(() =>
    expect(rows()).toEqual([
      expect.stringMatching(/^Slot 1 First rig/),
      expect.stringMatching(/^Slot 3 Test rig.*Playing$/),
      expect.stringMatching(/^ ?Extra rig.*Outside bank/),
    ]),
  );

  vi.mocked(keepReady).mockResolvedValue({ revisions: ['rig', 'first'] });
  fireEvent(window, new Event('oxidal-bank-change'));
  await waitFor(() =>
    expect(rows().slice(0, 2)).toEqual([
      expect.stringMatching(/^Slot 1 Test rig/),
      expect.stringMatching(/^Slot 2 First rig/),
    ]),
  );

  vi.mocked(keepReady).mockRejectedValue(new Error('Offline'));
  fireEvent(window, new Event('oxidal-bank-change'));
  await waitFor(() => expect(rows().join()).not.toMatch(/Slot|Outside bank/));

  const opened = vi.fn();
  window.addEventListener(OPEN_SCREEN_EVENT, opened);
  fireEvent.click(list.getByRole('button', { name: 'Open Gapless Bank' }));
  window.removeEventListener(OPEN_SCREEN_EVENT, opened);
  expect(opened).toHaveBeenCalledOnce();
  expect(opened.mock.calls[0]![0].detail).toEqual({ screen: 'gapless' });
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Loaded presets' })).toBeNull(),
  );
});

it('shares exact block scene drafts and retains the local draft after a stale write', async () => {
  let device: SharedSceneDraft = { revision: 0, draft: null };
  vi.mocked(sceneDraft).mockImplementation(async (update) => {
    if (update) {
      if (update.expected_revision !== device.revision)
        throw new Error('Stale');
      device = { revision: device.revision + 1, draft: update.draft };
    }
    return device;
  });
  const state = setup('mine', [], true);
  state.control!.scenes = {
    fade_ms: 15,
    branches: [],
    scenes: [
      { id: 'clean', name: 'Clean', gains: [] },
      { id: 'lead', name: 'Lead', gains: [] },
    ],
  };
  await waitFor(() => expect(vi.mocked(sceneDraft)).toHaveBeenCalled());
  const editScenes = await sceneOption('Edit scenes');
  await waitFor(() => expect(editScenes).toBeEnabled());
  fireEvent.click(editScenes);
  const grid = screen.getByRole('dialog', { name: 'Edit scenes' });
  const clean = within(grid).getByRole('button', { name: / in Clean: O/ });
  fireEvent.click(clean);
  await waitFor(() =>
    expect(device.draft?.bypass?.clean).toEqual([{ node: 'amp', value: true }]),
  );
  expect(clean).toHaveAttribute('aria-pressed', 'false');
  expect(
    within(grid).getByRole('button', { name: / in Lead: O/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(vi.mocked(rigAudioCommand)).not.toHaveBeenCalled();
  device = { ...device, revision: device.revision + 1 };
  fireEvent.click(within(grid).getByRole('button', { name: / in Lead: O/ }));
  await waitFor(() =>
    expect(
      within(grid).getByRole('button', { name: 'Save scenes' }),
    ).toBeDisabled(),
  );
  expect(
    within(grid).getByRole('button', { name: / in Lead: O/ }),
  ).toHaveAttribute('aria-pressed', 'false');
  expect(device.draft?.bypass?.lead).toBeUndefined();
  fireEvent.click(within(grid).getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: 'Share my draft' }));
  await waitFor(() =>
    expect(device.draft?.bypass?.lead).toEqual([{ node: 'amp', value: true }]),
  );
});

it('edits exact inner block scene states from saved defaults without using current power or sending legacy audio writes', async () => {
  let device: SharedSceneDraft = { revision: 0, draft: null };
  vi.mocked(sceneDraft).mockImplementation(async (update) => {
    if (update) device = { revision: device.revision + 1, draft: update.draft };
    return device;
  });
  const state = setup('mine', [], true);
  state.control!.native_bypass_defaults = [
    { node: 'amp', block: 'pedal', value: true },
  ];
  state.control!.controls.push({
    target: { kind: 'native', node: 'amp', parameter: 'block:pedal:enabled' },
    label: 'Pedal power',
    display: 'On',
    value: 1,
    minimum: 0,
    maximum: 1,
    toggle: true,
    integer: true,
    logarithmic: false,
  });
  state.control!.scenes = {
    fade_ms: 15,
    branches: [],
    scenes: [
      { id: 'clean', name: 'Clean', gains: [] },
      { id: 'lead', name: 'Lead', gains: [] },
    ],
  };
  const edit = await sceneOption('Edit scenes');
  await waitFor(() => expect(edit).toBeEnabled());
  fireEvent.click(edit);
  const grid = screen.getByRole('dialog', { name: 'Edit scenes' });
  const clean = within(grid).getByRole('button', {
    name: /Pedal power in Clean: O/,
  });
  expect(clean).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(clean);
  await waitFor(() =>
    expect(device.draft?.native_bypass?.clean).toEqual([
      { node: 'amp', block: 'pedal', value: false },
    ]),
  );
  expect(
    within(grid).getByRole('button', { name: /Pedal power in Lead: O/ }),
  ).toHaveAttribute('aria-pressed', 'false');
  expect(within(grid).getByRole('button', { name: 'Clean' })).toBeDisabled();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('offers native capture scene settings only from verified saved defaults', async () => {
  let device: SharedSceneDraft = { revision: 0, draft: null };
  vi.mocked(sceneDraft).mockImplementation(async (update) => {
    if (update) device = { revision: device.revision + 1, draft: update.draft };
    return device;
  });
  const state = setup('mine', [], true);
  const target = { node: 'amp', parameter: 'block:capture:inputGain' };
  state.control!.capture_defaults = [{ ...target, value: 0.5 }];
  state.control!.controls.push({
    target: { kind: 'native', ...target },
    label: 'Capture input gain',
    display: '+4.8 dB',
    value: 0.6,
    minimum: 0,
    maximum: 1,
    toggle: false,
    integer: false,
    logarithmic: false,
  });
  state.control!.scenes = {
    fade_ms: 15,
    branches: [],
    scenes: [
      { id: 'clean', name: 'Clean', gains: [] },
      { id: 'lead', name: 'Lead', gains: [] },
    ],
  };
  state.control!.scene = 'clean';
  fireEvent.click(await sceneOption(/^Scene settings/));
  const settings = await screen.findByRole('group', {
    name: 'Capture settings in scenes',
  });
  fireEvent.click(within(settings).getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Update scene' }));
  await waitFor(() =>
    expect(device.draft?.native_controls?.clean).toEqual([
      { ...target, value: 0.6 },
    ]),
  );
  expect(device.draft?.native_controls?.lead).toBeUndefined();
  expect(vi.mocked(rigAudioCommand)).not.toHaveBeenCalled();
});
it('reports native engines separately from actual blocks and A2 quality', async () => {
  const state = setup();
  state.control!.authoring = [
    {
      node: 'amp',
      status: {
        layout: {
          left: [{ block_id: 'full' }, { insert: true }],
          right: [{ block_id: 'scaled' }],
        },
        settings: [
          { target: 'block:full:slimSize', value: 1 },
          { target: 'block:scaled:slimSize', value: 0.5 },
          { target: 'osEnabled', value: 1 },
          { target: 'osFactor', display: '8x' },
        ],
      },
    },
  ] as unknown as NonNullable<typeof state.control>['authoring'];

  expect(await screen.findByText('1 NAM block')).toBeVisible();
  expect(screen.getByText('2 chain blocks')).toBeVisible();
  expect(
    screen.getByText('A2 size · 1 Full · 0 Lite · 1 scaled'),
  ).toBeVisible();
  expect(screen.getByText('Oversampling · 8x')).toBeVisible();
});

it("undoes and redoes a native adjustment from the current preset's slimbar", async () => {
  const state = setup();
  const authoring = (undone: boolean) =>
    [
      {
        node: 'amp',
        status: {
          can_undo: !undone,
          can_redo: undone,
          layout: { left: [], right: [], stereo: false },
          settings: [],
        },
      },
    ] as NonNullable<typeof state.control>['authoring'];
  state.control!.authoring = authoring(false);
  const undone = {
    ...state,
    revision: 3,
    control: { ...state.control!, revision: 4, authoring: authoring(true) },
  };
  vi.mocked(rigAudioCommand).mockResolvedValueOnce(undone);

  const bar = await screen.findByRole('toolbar', { name: 'Chain tools' });
  fireEvent.click(await within(bar).findByRole('button', { name: 'Changes' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Undo edit' }));
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(state, {
      kind: 'authoring',
      command: {
        session: 'audio',
        expected_revision: 3,
        node: 'amp',
        action: { kind: 'undo' },
      },
    }),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Redo edit' })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Redo edit' }));
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(undone, {
      kind: 'authoring',
      command: {
        session: 'audio',
        expected_revision: 4,
        node: 'amp',
        action: { kind: 'redo' },
      },
    }),
  );
  expect(playScenes).not.toHaveBeenCalled();
});

it('opens an insertion inside a mixed native chain without reordering it', async () => {
  const state = setup();
  const built = serialRig(
    'test-preset',
    'Test rig',
    [
      {
        kind: 'native',
        id: 'amp',
        name: 'Amp',
        preset: { sha256: 'a'.repeat(64), size_bytes: 1 },
        source: { kind: 'original', preset: 'a'.repeat(64) },
      } as never,
    ],
    'profile',
    false,
  );
  vi.mocked(rigDocument).mockResolvedValue({
    revision: 'rig',
    manifest: JSON.parse(built.manifest_json),
  } as never);
  state.configured!.stream = { input: { sample_rate: 48000 } } as never;
  state.control!.authoring = [
    {
      node: 'amp',
      status: {
        layout: {
          stereo: false,
          left: [
            { id: 'one', insert: false },
            { id: 'two', insert: false },
            { id: 'free', insert: true },
          ],
          right: [],
        },
      },
    },
  ] as unknown as NonNullable<typeof state.control>['authoring'];
  state.control!.slots = [
    {
      node: 'amp',
      slots: [{ target: 'free', position: { lane: 0, index: 2 } }],
    },
  ];
  state.control!.controls.push({
    target: { kind: 'native', node: 'amp', parameter: 'block:two:enabled' },
    label: 'Second amp · left · enabled',
    display: 'On',
    value: 1,
    minimum: 0,
    maximum: 1,
    toggle: true,
    integer: false,
    logarithmic: false,
  });
  cleanup();
  const { result } = renderHook(() =>
    useMixedRigSession({
      connected: true,
      onPlaying: () => {},
      onPresent: () => {},
      otherPlaying: false,
    }),
  );
  await waitFor(() => expect(result.current.view?.nativeTiles).toBeDefined());
  act(() => result.current.addBefore('amp::two'));
  await waitFor(() =>
    expect(result.current.laneSlot).toMatchObject({
      node: 'amp',
      target: 'free',
      reorder: { lane: 'left', block_ids: ['one', 'free', 'two'] },
    }),
  );
  expect(rigAudioCommand).not.toHaveBeenCalled();
  act(() => result.current.setLaneSlot(null));
  expect(result.current.laneSlot).toBeNull();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('keeps internal split, merge and gain routing out of the player', async () => {
  setup('mine', [], false, true);

  await screen.findByRole('button', {
    name: /^TONE3000 TONE3000 · Preset$/i,
  });
  expect(screen.queryByText('Merge · L')).not.toBeInTheDocument();
  expect(screen.queryByText('Merge · R')).not.toBeInTheDocument();
  expect(screen.queryByText('Input 1')).not.toBeInTheDocument();
});
it('keeps Perform mounted behind a clear loader while a preset switches', async () => {
  setPerform({ on: true, mode: 'presets' });
  const state = setup();
  state.phase = 'starting';

  expect(await screen.findByText('Switching preset…')).toBeVisible();
  expect(
    screen.getByText('Perform stays open while the next chain is prepared.'),
  ).toBeVisible();
  expect(
    screen.queryByRole('region', { name: 'Sounding mixed rig' }),
  ).not.toBeInTheDocument();
});
it('hides the old Rig chain behind a loader while a preset prepares', async () => {
  const state = setup();
  state.phase = 'starting';

  const rig = await screen.findByRole('region', { name: 'Sounding mixed rig' });
  expect(rig).toHaveAttribute('data-loading', 'true');
  expect(screen.getByText('Preparing preset…')).toBeVisible();
  expect(screen.getByText('Waiting for the audio engine…')).toBeVisible();
});
it('groups native controls in hybrid rigs and toggles booleans without a slider', async () => {
  const state = setup();
  await openAllControls();
  await screen.findByRole('slider', {
    name: 'Output',
    value: { text: '0 dB' },
  });
  expect(
    screen.queryByRole('slider', { name: 'Pitch', value: { text: '-12 st' } }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Pitch' }));
  expect(
    screen.getByRole('slider', { name: 'Pitch', value: { text: '-12 st' } }),
  ).toHaveAttribute('aria-valuenow', '0');
  expect(screen.getByText('-12 st')).toBeVisible();
  expect(
    screen.queryByRole('slider', { name: 'Output', value: { text: '0 dB' } }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Stereo' }));
  expect(
    screen.getByRole('slider', {
      name: 'Alignment offset',
      value: { text: '0 ms' },
    }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Gate' }));
  const toggle = screen.getByRole('switch', { name: 'Gate enabled' });
  expect(toggle).not.toBeChecked();
  // A toggle switches at once: no adjustment dialog opens over the sheet.
  const sheets = screen.queryAllByRole('dialog').length;
  fireEvent.click(toggle);
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(state, {
      kind: 'control',
      command: {
        session: 'audio',
        expected_revision: 3,
        target: { kind: 'native', node: 'amp', parameter: 'gateEnabled' },
        value: 1,
      },
    }),
  );
  expect(screen.queryAllByRole('dialog')).toHaveLength(sheets);
});

/** The scene tools sit behind the scene row's ⋯ (C2): open it first. */
async function sceneOption(name: string | RegExp) {
  const options = await screen.findByRole('button', { name: 'Scene options' });
  await waitFor(() => expect(options).toBeEnabled());
  fireEvent.click(options);
  return screen.findByRole('button', { name });
}

/** Save a copy: in More while nothing has changed (the chain bar's Save waits for a change). */
async function openSaveCopy() {
  const more = await screen.findByRole('button', {
    name: 'More preset actions',
  });
  await waitFor(() => expect(more).toBeEnabled());
  fireEvent.click(more);
  const open = await screen.findByRole('button', { name: /^Save a copy/ });
  await waitFor(() => expect(open).toBeEnabled());
  fireEvent.click(open);
}

it('keeps hybrid save beside the chain and saves only a confirmed opening', async () => {
  const state = setup();
  await screen.findByRole('button', { name: 'More preset actions' });
  expect(
    screen.queryByRole('textbox', { name: 'Preset name' }),
  ).not.toBeInTheDocument();
  await openSaveCopy();
  // Test rig is already in Mine, so the copy is named apart from it.
  expect(screen.getByRole('textbox', { name: 'Preset name' })).toHaveValue(
    'Test rig copy',
  );
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'My stage sound' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(state, {
      kind: 'save',
      name: 'My stage sound',
    }),
  );
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  expect(screen.queryByText('Saved for offline use')).not.toBeInTheDocument();
});
it('saves what plays when the last knob move settles after Save opened', async () => {
  const state = setup();
  await openSaveCopy();
  const settled = {
    ...state,
    revision: 9,
    control: { ...state.control!, revision: 4 },
  };
  vi.mocked(rigAudioState).mockResolvedValue(settled);
  vi.mocked(rigAudioCommand).mockResolvedValue(settled);
  const calls = vi.mocked(rigAudioState).mock.calls.length;
  await waitFor(() =>
    expect(vi.mocked(rigAudioState).mock.calls.length).toBeGreaterThan(calls),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(
      settled,
      expect.objectContaining({ kind: 'save' }),
    ),
  );
  expect(screen.queryByText(/^The rig changed/)).not.toBeInTheDocument();
});
it('rejects saving a different hybrid revision while its name dialog is open', async () => {
  const state = setup();
  await openSaveCopy();
  const other = 'd'.repeat(64);
  vi.mocked(rigAudioState).mockResolvedValue({
    ...state,
    revision: 9,
    configured: { ...state.configured!, revision: other },
    control: { ...state.control!, session: 'other', source_revision: other },
  });
  await screen.findByText('The rig changed. Close and reopen Save copy.');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('offers both hybrid insertion lanes and carries the chosen position to the picker', async () => {
  const state = setup();
  state.control!.slots = [
    {
      node: 'amp',
      slots: [
        { target: 'left-insert', position: { lane: 0, index: 0 } },
        { target: 'right-insert', position: { lane: 1, index: 2 } },
      ],
    },
  ] as NonNullable<typeof state.control>['slots'];
  await openAllControls();
  fireEvent.click(await screen.findByRole('button', { name: 'Add block' }));
  fireEvent.click(
    screen.getByRole('button', { name: /Add NAM|Amp, pedal or rig capture/ }),
  );
  expect(
    screen.getByRole('button', { name: 'Left chain · position 1' }),
  ).toBeEnabled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Right chain · position 3' }),
  );
  expect(screen.getByTestId('model-picker')).toHaveTextContent(
    'Right chain · position 3',
  );
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('shows artwork for the selected hybrid assignment rather than another block', async () => {
  const state = setup();
  state.control!.eq = [
    { node: 'amp', blocks: [{ block_id: 'a' }, { block_id: 'b' }] },
  ] as NonNullable<typeof state.control>['eq'];
  state.control!.models = [
    {
      node: 'amp',
      assignments: [
        { target: 'a', asset: 'asset-a' },
        { target: 'b', asset: 'asset-b' },
      ],
    },
  ] as NonNullable<typeof state.control>['models'];
  await openAllControls();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Select model 1' }),
  );
  expect(screen.getByTestId('model-artwork')).toHaveTextContent('asset-a');
  fireEvent.click(screen.getByRole('button', { name: 'Select model 2' }));
  expect(screen.getByTestId('model-artwork')).toHaveTextContent('asset-b');
});

it('keeps gain-snapshot scenes usable when they share one native chain', async () => {
  const state = setup();
  state.control!.scenes = {
    fade_ms: 15,
    scenes: [
      { id: 'scene-1', name: 'Dry', gains: [] },
      { id: 'scene-2', name: 'Interlock', gains: [] },
    ],
  };
  state.control!.scene = 'scene-2';

  const active = await screen.findByRole('button', {
    name: 'Scene 2: Interlock',
  });
  expect(active).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('Scene branches')).not.toBeInTheDocument();
});

it('explains the sounding scene as a branch mix rather than another chain', async () => {
  const state = setup();
  state.control!.scenes = {
    fade_ms: 15,
    scenes: [
      {
        id: 'scene-1',
        name: 'Held foreground',
        gains: [
          { node: 'live-send', port: 0, value: 0.4 },
          { node: 'hold-send', port: 0, value: 1 },
        ],
      },
    ],
    branches: [
      {
        id: 'live',
        name: 'Live',
        gains: [{ node: 'live-send', port: 0, value: 1 }],
      },
      {
        id: 'held',
        name: 'Held layer',
        gains: [{ node: 'hold-send', port: 0, value: 1 }],
      },
    ],
  };
  state.control!.scene = 'scene-1';

  // The selected tab names the scene; no second line repeats it.
  expect(await screen.findAllByText('Held foreground')).toHaveLength(1);
  // The scene's path levels are in Scene settings, behind the scene row's ⋯.
  fireEvent.click(await sceneOption(/^Scene settings/));
  expect(
    screen.getByText(/Block controls are shared by every scene/),
  ).toBeVisible();
  expect(screen.getByText('Live · 40%')).toBeVisible();
  expect(screen.getByText('Held layer · 100%')).toBeVisible();
});

it('keeps a custom branch mix attached to its scene and offers Update scene', async () => {
  // The device's shared copy of the draft (7.7).
  let device: SharedSceneDraft = { revision: 0, draft: null };
  vi.mocked(sceneDraft).mockImplementation(async (update) => {
    if (update && JSON.stringify(update.draft) !== JSON.stringify(device.draft))
      device = { revision: device.revision + 1, draft: update.draft };
    return device;
  });
  const state = setup('mine', [], true);
  state.control!.scenes = {
    fade_ms: 15,
    scenes: [
      {
        id: 'scene-1',
        name: 'Clean',
        gains: [{ node: 'mix', port: 0, value: 1 }],
      },
      {
        id: 'scene-2',
        name: 'Stage mix',
        gains: [{ node: 'mix', port: 0, value: 1 }],
      },
    ],
    branches: [
      {
        id: 'amp',
        name: 'Amp',
        gains: [{ node: 'mix', port: 0, value: 1 }],
      },
    ],
  };
  state.control!.scene = 'scene-1';
  state.control!.branches = [
    { id: 'amp', name: 'Amp', enabled: true, partial: false },
  ];
  state.control!.controls.push({
    target: { kind: 'merge', node: 'mix', port: 0 },
    label: 'Amp level',
    display: '100%',
    toggle: false,
    value: 1,
    minimum: 0,
    maximum: 1,
    integer: false,
    logarithmic: false,
  });
  const changed = structuredClone(state);
  changed.control!.scene = null;
  changed.control!.branches![0]!.enabled = false;
  changed.control!.controls.find(
    (control) => control.target.kind === 'merge',
  )!.value = 0;
  vi.mocked(rigAudioCommand).mockResolvedValue(changed);

  const pad = await screen.findByRole('button', { name: 'Scene 2: Stage mix' });
  await waitFor(() => expect(pad).toBeEnabled());
  expect(pad).toHaveAttribute('aria-pressed', 'false');
  vi.mocked(rigAudioState).mockResolvedValue(changed);
  fireEvent.click(pad);

  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalled());
  expect(await screen.findByText(/^Editing scene/)).toBeVisible();
  expect(screen.getByText('Modified mix')).toBeVisible();
  const update = screen.getByRole('button', { name: 'Update scene' });
  expect(update).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Discard changes' })).toBeEnabled();
  // Save while the heard mix differs from its scene asks what to keep (V37).
  fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
  const review = await screen.findByRole('dialog', {
    name: 'Save this preset?',
  });
  expect(
    within(review).getByRole('button', { name: 'Update Stage mix and save' }),
  ).toBeEnabled();
  expect(
    within(review).getByRole('button', { name: 'Save without this mix' }),
  ).toBeDisabled();
  fireEvent.click(within(review).getByRole('button', { name: 'Cancel' }));
  expect(
    screen.queryByRole('dialog', { name: 'Save this preset?' }),
  ).toBeNull();
  vi.mocked(publishRig).mockClear();
  fireEvent.click(update);
  // Update scene changes the draft only; nothing is published until Save.
  expect(
    await screen.findByText('1 scene updated · not saved yet.'),
  ).toBeVisible();
  expect(screen.getByText('Updated · not saved')).toBeVisible();
  // A reload of this tab keeps the unsaved update for the same audio session.
  expect(
    JSON.parse(sessionStorage.getItem('oxidal.mixed.scene-draft')!).gains,
  ).toHaveProperty('scene-2');
  // Another browser sees it too: a new tab with nothing stored reads the
  // draft the device holds.
  await waitFor(() => expect(device.draft?.gains).toHaveProperty('scene-2'));
  cleanup();
  sessionStorage.removeItem('oxidal.mixed.scene-draft');
  render(
    <MixedRig
      connected
      onPlaying={() => {}}
      onPresent={() => {}}
      otherPlaying={false}
    />,
  );
  expect(
    await screen.findByText('1 scene updated · not saved yet.'),
  ).toBeVisible();
  expect(publishRig).not.toHaveBeenCalled();
  // The chain bar's Save waits until the scene updates are saved or discarded.
  expect(
    await within(
      screen.getByRole('toolbar', { name: 'Chain tools' }),
    ).findByRole('button', { name: 'Save' }, { timeout: 5000 }),
  ).toBeDisabled();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save preset' })).toBeEnabled(),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Discard scene updates' }),
  );
  await waitFor(() =>
    expect(screen.queryByText(/not saved yet/)).not.toBeInTheDocument(),
  );
  expect(publishRig).not.toHaveBeenCalled();
  // Save as new scene keeps the heard mix as a new draft scene (7.7).
  fireEvent.click(screen.getByRole('button', { name: 'Save as new scene…' }));
  const naming = await screen.findByRole('dialog', {
    name: 'Save as new scene',
  });
  expect(
    within(naming).getByRole('button', { name: 'Add scene' }),
  ).toBeDisabled();
  fireEvent.change(within(naming).getByLabelText('Scene name'), {
    target: { value: 'Amp off' },
  });
  fireEvent.click(within(naming).getByRole('button', { name: 'Add scene' }));
  expect(await screen.findByText(/New: Amp off\./)).toBeVisible();
  expect(publishRig).not.toHaveBeenCalled();
});

it('performs a preset with effects: a Hold tile engages the hold, other tiles switch in and out', async () => {
  const toggle = (node: string, kind: string, symbol?: string) => ({
    target: symbol ? { kind, node, symbol } : { kind, node },
    label: symbol ?? 'Bypass',
    display: '',
    toggle: true,
    value: 0,
    minimum: 0,
    maximum: 1,
    integer: false,
    logarithmic: false,
  });
  const state = {
    phase: 'running',
    session: 'daemon',
    revision: 2,
    configured: { revision: 'rig' },
    control: {
      session: 'audio',
      source_revision: 'rig',
      revision: 3,
      controls: [toggle('hold', 'lv2', 'hold'), toggle('hold', 'bypass')],
      eq: [],
      slots: [],
    },
  } as unknown as Awaited<ReturnType<typeof rigAudioState>>;
  vi.mocked(rigAudioState).mockResolvedValue(state);
  vi.mocked(rigAudioCommand).mockResolvedValue(state);
  const edge = (
    from: string,
    fromPort: number,
    to: string,
    toPort: number,
  ) => ({
    from: { node: from, port: fromPort },
    to: { node: to, port: toPort },
  });
  vi.mocked(rigDocument).mockResolvedValue({
    revision: 'rig',
    manifest: {
      name: 'Hold rig',
      extensions: {
        'urn:oxidal:authoring': { labels: { hold: 'Oxidal Hold (Stereo)' } },
      },
      resources: [],
      tone3000: { instances: [{ id: 'native' }] },
      oxidal: {
        lv2: [{ id: 'hold', pluginUri: 'urn:oxidal:plugin:hold#stereo' }],
        graph: {
          nodes: [
            { id: 'in', kind: 'input' },
            { id: 'amp', kind: 'tone3000', instance: 'native' },
            { id: 'hold', kind: 'lv2', instance: 'hold' },
            { id: 'out', kind: 'output' },
          ],
          edges: [
            edge('in', 0, 'amp', 0),
            edge('in', 1, 'amp', 1),
            edge('amp', 0, 'hold', 0),
            edge('amp', 1, 'hold', 1),
            edge('hold', 0, 'out', 0),
            edge('hold', 1, 'out', 1),
          ],
        },
      },
    },
  } as unknown as Awaited<ReturnType<typeof rigDocument>>);
  render(
    <MixedRig
      connected
      onPlaying={() => {}}
      onPresent={() => {}}
      otherPlaying={false}
    />,
  );
  const perform = await screen.findByRole('button', { name: 'Perform view' });
  await waitFor(() => expect(perform).toBeEnabled());
  act(() => setPerform({ on: true }));
  const tile = await screen.findByRole(
    'button',
    {
      name: /Oxidal Hold \(Stereo\) on$/,
    },
    { timeout: 3000 },
  );
  expect(tile).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(tile);
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(state, {
      kind: 'control',
      command: {
        session: 'audio',
        expected_revision: 3,
        target: { kind: 'lv2', node: 'hold', symbol: 'hold' },
        value: 1,
      },
    }),
  );
  // Back to the rig view.
  fireEvent.click(screen.getByRole('button', { name: /back to Rig/i }));
  expect(
    await screen.findByRole('button', { name: 'Perform view' }),
  ).toBeVisible();
});

it('performs Echo with a Hold control as an on and off tile', async () => {
  const toggle = (node: string, kind: string, symbol?: string) => ({
    target: symbol ? { kind, node, symbol } : { kind, node },
    label: symbol ?? 'Bypass',
    display: '',
    toggle: true,
    value: 0,
    minimum: 0,
    maximum: 1,
    integer: false,
    logarithmic: false,
  });
  const state = {
    phase: 'running',
    session: 'daemon',
    revision: 2,
    configured: { revision: 'rig' },
    control: {
      session: 'audio',
      source_revision: 'rig',
      revision: 3,
      controls: [toggle('hold', 'lv2', 'hold'), toggle('hold', 'bypass')],
      eq: [],
      slots: [],
    },
  } as unknown as Awaited<ReturnType<typeof rigAudioState>>;
  vi.mocked(rigAudioState).mockResolvedValue(state);
  vi.mocked(rigAudioCommand).mockResolvedValue(state);
  const edge = (
    from: string,
    fromPort: number,
    to: string,
    toPort: number,
  ) => ({
    from: { node: from, port: fromPort },
    to: { node: to, port: toPort },
  });
  vi.mocked(rigDocument).mockResolvedValue({
    revision: 'rig',
    manifest: {
      name: 'Echo rig',
      extensions: {
        'urn:oxidal:authoring': { labels: { hold: 'Oxidal Echo (Stereo)' } },
      },
      resources: [],
      tone3000: { instances: [{ id: 'native' }] },
      oxidal: {
        lv2: [{ id: 'hold', pluginUri: 'urn:oxidal:plugin:echo#stereo' }],
        graph: {
          nodes: [
            { id: 'in', kind: 'input' },
            { id: 'amp', kind: 'tone3000', instance: 'native' },
            { id: 'hold', kind: 'lv2', instance: 'hold' },
            { id: 'out', kind: 'output' },
          ],
          edges: [
            edge('in', 0, 'amp', 0),
            edge('in', 1, 'amp', 1),
            edge('amp', 0, 'hold', 0),
            edge('amp', 1, 'hold', 1),
            edge('hold', 0, 'out', 0),
            edge('hold', 1, 'out', 1),
          ],
        },
      },
    },
  } as unknown as Awaited<ReturnType<typeof rigDocument>>);
  render(
    <MixedRig
      connected
      onPlaying={() => {}}
      onPresent={() => {}}
      otherPlaying={false}
    />,
  );
  const perform = await screen.findByRole('button', { name: 'Perform view' });
  await waitFor(() => expect(perform).toBeEnabled());
  act(() => setPerform({ on: true }));
  const tile = await screen.findByRole(
    'button',
    {
      name: /Oxidal Echo \(Stereo\) on$/,
    },
    { timeout: 3000 },
  );
  // Echo is in (bypass 0) and its hold is off: the tile shows Echo on.
  expect(tile).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(tile);
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(state, {
      kind: 'control',
      command: {
        session: 'audio',
        expected_revision: 3,
        target: { kind: 'bypass', node: 'hold' },
        value: 1,
      },
    }),
  );
  // Back to the rig view.
  fireEvent.click(screen.getByRole('button', { name: /back to Rig/i }));
  expect(
    await screen.findByRole('button', { name: 'Perform view' }),
  ).toBeVisible();
});

it('keeps an edit of a TONE3000 rig as an unsaved Oxidal working copy until Save a copy', async () => {
  const state = setup('tone3000');
  const edited = {
    ...state,
    revision: 3,
    control: { ...state.control!, revision: 4, modified: true },
  };
  const copy = 'c'.repeat(64);
  const saved = {
    ...edited,
    revision: 4,
    save: {
      source_session: 'audio',
      source_control_revision: 4,
      running: false,
      saved_revision: copy,
      error: null,
    },
  };
  const copied = {
    ...saved,
    revision: 5,
    configured: { revision: copy },
    control: { ...state.control!, source_revision: copy, modified: false },
  };
  vi.mocked(rigAudioCommand)
    .mockResolvedValueOnce(edited)
    .mockResolvedValueOnce(saved);
  vi.mocked(libraryCatalog).mockResolvedValue({
    revision: 'catalog',
    items: [{ kind: 'rig', id: copy, origin: 'mine', name: 'Test rig' }],
  } as never);
  await openAllControls();
  fireEvent.click(await screen.findByRole('button', { name: 'Gate' }));
  vi.mocked(rigAudioState).mockResolvedValue(
    copied as Awaited<ReturnType<typeof rigAudioState>>,
  );
  fireEvent.click(screen.getByRole('switch', { name: 'Gate enabled' }));
  expect(await screen.findByText(/^Unsaved changes to Test rig/)).toHaveClass(
    'sr-only',
  );
  expect(rigAudioCommand).toHaveBeenNthCalledWith(2, edited, {
    kind: 'save',
    name: 'Test rig',
    working: true,
  });
  expect(playScenes).toHaveBeenCalledWith(copy);
  // The working copy replaces the original document. Close its sheet only
  // after the new controls have mounted, including on a slow document read.
  await waitFor(() => expect(rigDocument).toHaveBeenCalledWith(copy));
  fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
  await waitFor(() =>
    expect(screen.queryAllByRole('dialog', { hidden: true })).toHaveLength(0),
  );
  // Wait for the working copy's document and controls to match before saving.
  const save = await waitFor(() => {
    const tools = screen.getByRole('toolbar', { name: 'Chain tools' });
    const button = within(tools).getByRole('button', { name: /^Save$/ });
    expect(button).toBeEnabled();
    return button;
  });
  fireEvent.click(save);
  const dialog = await screen.findByRole('dialog', { name: 'Save a copy' });
  const name = within(dialog).getByRole('textbox', { name: 'Preset name' });
  expect(name).toHaveValue('Test rig copy');
  fireEvent.change(name, { target: { value: 'My rig' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save a copy' }));
  await waitFor(() =>
    expect(libraryCatalog).toHaveBeenCalledWith({
      expected_revision: 'catalog',
      entry_kind: 'rig',
      id: copy,
      action: { kind: 'keep', name: 'My rig' },
    }),
  );
  await waitFor(() =>
    expect(
      screen.queryByText(/^Unsaved changes to Test rig/),
    ).not.toBeInTheDocument(),
  );
});

/** Two parallel effects, Clean and Dirt, sounding with a path level each side. */
function twoPaths(
  controlPorts: Lv2Plugin['ports'] = [],
  liveControls: RigControl[] = [],
  phase: 'running' | 'stopped' | 'failed' = 'running',
) {
  const audioPorts = ['in_l', 'out_l', 'in_r', 'out_r'].map(
    (symbol, index): Lv2Plugin['ports'][number] => ({
      index,
      symbol,
      audio: true,
      control: false,
      atom: false,
      input: symbol.startsWith('in'),
      output: symbol.startsWith('out'),
      integer: false,
      toggled: false,
      logarithmic: false,
      latency: false,
      minimum: null,
      maximum: null,
      default: null,
    }),
  );
  const plugin: Lv2Plugin = {
    name: 'Verb',
    uri: 'urn:example:verb',
    unsupported: null,
    ports: [
      ...audioPorts,
      ...controlPorts.map((port, index) => ({
        ...port,
        index: audioPorts.length + index,
      })),
    ],
  };
  const effect = (id: string) => ({ ...lv2Effect(plugin), id, name: id });
  const built = buildRoute(
    'preset',
    'Two paths',
    [
      {
        kind: 'split',
        split: 'split',
        merge: 'merge',
        gains: [1, 1],
        branches: [[effect('clean')], [effect('dirt')]],
      },
    ],
    'prof',
  );
  const manifest = JSON.parse(built.manifest_json);
  const state = {
    phase: 'running',
    session: 'daemon',
    revision: 2,
    configured: { revision: 'rig', stream: { input: { sample_rate: 48000 } } },
    control: {
      session: 'audio',
      source_revision: 'rig',
      revision: 3,
      modified: false,
      eq: [],
      controls: [
        ...liveControls,
        ...['left', 'right'].map((side) => ({
          target: { kind: 'merge', node: `merge-${side}`, port: 1 },
          label: 'Level',
          display: '100%',
          toggle: false,
          value: 1,
          minimum: 0,
          maximum: 4,
          integer: false,
          logarithmic: false,
        })),
        ...['clean', 'dirt'].map((node) => ({
          target: { kind: 'bypass', node },
          label: 'Bypass',
          display: '',
          toggle: true,
          value: 0,
          minimum: 0,
          maximum: 1,
          integer: false,
          logarithmic: false,
        })),
      ],
    },
  } as never;
  // A rig that is not playing has no live control state.
  if (phase !== 'running') {
    (state as { phase: string }).phase = phase;
    (state as { control: unknown }).control = null;
    (state as { configured: unknown }).configured = {
      revision: 'rig',
      stream: {
        input: { sample_rate: 48000, period_frames: 64 },
        output: { sample_rate: 48000, period_frames: 64 },
      },
    };
  }
  vi.mocked(rigAudioState).mockResolvedValue(state);
  vi.mocked(rigAudioCommand).mockResolvedValue(state);
  vi.mocked(rigDocument).mockResolvedValue({
    revision: 'rig',
    manifest,
  } as never);
  vi.mocked(installedLv2).mockResolvedValue([plugin]);
  vi.mocked(rigLibrary).mockResolvedValue({
    presets: [],
    native_profile: 'prof',
  } as never);
  vi.mocked(libraryCatalog).mockResolvedValue({
    items: [{ kind: 'rig', id: 'rig', origin: 'mine', name: 'Two paths' }],
  } as never);
  vi.mocked(publishRig).mockReset();
  vi.mocked(publishRig).mockResolvedValue({ revision: 'next' } as never);
  render(
    <MixedRig
      connected
      onPlaying={() => {}}
      onPresent={() => {}}
      otherPlaying={false}
    />,
  );
  return {
    manifest,
    state: state as Awaited<ReturnType<typeof rigAudioState>>,
  };
}
it.each(['stopped', 'failed'] as const)(
  'edits the chain of a %s rig and keeps it as the draft without starting audio',
  async (phase) => {
    const { state, manifest } = twoPaths([], [], phase);
    // Whichever revision is asked for comes back as that revision.
    vi.mocked(rigDocument).mockImplementation(
      async (revision) => ({ revision, manifest }) as never,
    );
    vi.mocked(publishRig).mockImplementation(
      async (request) =>
        ({
          revision: 'next',
          manifest: JSON.parse(request.manifest_json),
        }) as never,
    );
    const chain = await screen.findByRole('group', { name: 'Signal chain' });
    fireEvent.click(
      await within(chain).findByRole('button', { name: /^dirt(?: |$)/i }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Remove dirt' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove dirt' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(publishRig).toHaveBeenCalled());
    await waitFor(() =>
      expect(rigAudioCommand).toHaveBeenCalledWith(state, {
        kind: 'draft',
        revision: 'next',
      }),
    );
    // The draft waits for Resume or Retry; nothing starts audio here.
    expect(playScenes).not.toHaveBeenCalled();
    expect(rigAudioCommand).not.toHaveBeenCalledWith(state, {
      kind: 'restart',
    });
  },
);

/** Shows the notices that the Rig posts, with their actions. */
function NoticeProbe() {
  const notices = useNotices();
  return (
    <ul aria-label="Notices">
      {notices.map((notice) => (
        <li key={notice.id}>
          {notice.text}
          {notice.action && (
            <button onClick={notice.action.run}>{notice.action.label}</button>
          )}
        </li>
      ))}
    </ul>
  );
}

it('offers Lite when the playing preset is too heavy, and changes nothing before the tap', async () => {
  resetNotices();
  vi.mocked(publishRig).mockReset();
  vi.mocked(publishRig).mockResolvedValue({
    revision: 'next',
    manifest: { name: 'Test rig' },
  } as never);
  vi.mocked(libraryCatalog).mockResolvedValue({ items: [] } as never);
  vi.mocked(rigLibrary).mockResolvedValue({ native_profile: 'p' } as never);
  let reading = 0;
  vi.mocked(monitoring).mockImplementation(async () => {
    reading++;
    return {
      sequence: reading,
      host: {},
      stream: { input: { sample_rate: 48_000 } },
      audio: {
        frames: reading * 5 * 48_000,
        deadline_misses: reading * 400,
        process_us_p95: 1400,
        deadline_us: 1333,
      },
    } as never;
  });
  const state = setup('mine', [], false, false, {
    configured: {
      revision: 'rig',
      stream: { input: { sample_rate: 48_000 }, output: {} },
    },
  });
  const saved = vi.mocked(rigDocument).getMockImplementation()!;
  vi.mocked(rigDocument).mockImplementation(async (revision) => {
    const document = await saved(revision);
    document.manifest.requiredExtensions = [];
    return document;
  });
  state.control!.authoring = [
    {
      node: 'amp',
      status: {
        settings: [{ target: 'block:full:slimSize', label: 'Size', value: 1 }],
      },
    },
  ] as unknown as NonNullable<typeof state.control>['authoring'];
  render(<NoticeProbe />);
  const button = await screen.findByRole(
    'button',
    { name: 'Switch to Lite' },
    { timeout: 6000 },
  );
  expect(screen.getByText(/This preset is too heavy/)).toBeVisible();
  expect(publishRig).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(publishRig).toHaveBeenCalledOnce());
  const sent = JSON.parse(
    vi.mocked(publishRig).mock.calls[0]![0].manifest_json,
  );
  expect(sent.extensions['urn:oxidal:processing:1']).toEqual({
    enabled: true,
    nam_size: 0,
  });
  // The saved preset stays: this is a working copy of it.
  expect(vi.mocked(publishRig).mock.calls[0]![0].working).toBe(true);
  cleanup();
  vi.mocked(monitoring).mockImplementation(async () => null as never);
}, 10_000);

it('removes the selected block with Delete and brings it back with Undo, on a rig that is not playing', async () => {
  resetNotices();
  const { state, manifest } = twoPaths([], [], 'stopped');
  let published = false;
  vi.mocked(rigAudioState).mockImplementation(
    async () =>
      (published
        ? { ...state, configured: { ...state.configured!, revision: 'next' } }
        : state) as never,
  );
  vi.mocked(rigDocument).mockImplementation(
    async (revision) => ({ revision, manifest }) as never,
  );
  vi.mocked(publishRig).mockImplementation(async (request) => {
    published = true;
    return {
      revision: 'next',
      manifest: JSON.parse(request.manifest_json),
    } as never;
  });
  render(<NoticeProbe />);
  const chain = await screen.findByRole('group', { name: 'Signal chain' });
  fireEvent.click(
    await within(chain).findByRole('button', { name: /^dirt(?: |$)/i }),
  );
  await screen.findByRole('button', { name: 'Remove dirt' });
  fireEvent.keyDown(document.body, { key: 'Delete' });
  await waitFor(() => expect(publishRig).toHaveBeenCalledTimes(1));
  const removed = JSON.parse(
    vi.mocked(publishRig).mock.calls[0]![0].manifest_json,
  );
  expect(
    removed.oxidal.graph.nodes.some(
      (node: { id: string }) => node.id === 'dirt',
    ),
  ).toBe(false);
  // The notice names the block and offers it back; nothing started audio.
  const list = await screen.findByRole('list', { name: 'Notices' });
  expect(await within(list).findByText(/Removed dirt/)).toBeVisible();
  expect(playScenes).not.toHaveBeenCalled();
  fireEvent.click(within(list).getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(publishRig).toHaveBeenCalledTimes(2));
  const restored = JSON.parse(
    vi.mocked(publishRig).mock.calls[1]![0].manifest_json,
  );
  expect(
    restored.oxidal.graph.nodes.some(
      (node: { id: string }) => node.id === 'dirt',
    ),
  ).toBe(true);
  expect(restored.id).toBe(manifest.id);
});

it('keeps the Undo message for a removed block until its sound has loaded', async () => {
  resetNotices();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const { state, manifest } = twoPaths([], [], 'stopped');
    let phase = 'stopped';
    let revision = state.configured!.revision;
    vi.mocked(rigAudioState).mockImplementation(
      async () =>
        ({
          ...state,
          phase,
          configured: { ...state.configured!, revision },
        }) as never,
    );
    vi.mocked(rigDocument).mockImplementation(
      async (opened) => ({ revision: opened, manifest }) as never,
    );
    vi.mocked(publishRig).mockImplementation(async (request) => {
      revision = 'next';
      phase = 'starting';
      return {
        revision,
        manifest: JSON.parse(request.manifest_json),
      } as never;
    });
    render(<NoticeProbe />);
    const chain = await screen.findByRole('group', { name: 'Signal chain' });
    fireEvent.click(
      await within(chain).findByRole('button', { name: /^dirt(?: |$)/i }),
    );
    await screen.findByRole('button', { name: 'Remove dirt' });
    fireEvent.keyDown(document.body, { key: 'Delete' });
    await screen.findByText(/Removed dirt/);
    await act(() => vi.advanceTimersByTimeAsync(15000));
    expect(screen.getByText(/Removed dirt/)).toBeVisible();
    // Let the page read that the sound has loaded, which starts the countdown.
    phase = 'stopped';
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByText(/Removed dirt/)).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(15000));
    expect(screen.queryByText(/Removed dirt/)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('keeps confirmed path levels and bypass settings when changing routing', async () => {
  const { state, manifest } = twoPaths();
  state.control!.modified = true;
  const confirmed = structuredClone(manifest) as RigDocument['manifest'];
  confirmed.oxidal!.graph.nodes.find((node) => node.id === 'dirt')!.bypassed =
    true;
  confirmed.oxidal!.graph.nodes.find(
    (node) => node.id === 'merge-left',
  )!.inputGains![1] = 0.4;
  const exported = {
    ...state,
    save: {
      working: true,
      running: false,
      saved_revision: 'snapshot',
      source_session: state.control!.session,
      source_control_revision: state.control!.revision,
    },
  };
  vi.mocked(rigAudioCommand).mockResolvedValueOnce(exported);
  vi.mocked(rigDocument).mockImplementation(async (revision) => ({
    revision,
    manifest: revision === 'snapshot' ? confirmed : manifest,
  }));

  fireEvent.click(
    await within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).findByRole('button', { name: /^dirt(?: |$)/i }),
  );
  await openRouting();
  fireEvent.click(
    within(
      await screen.findByRole('group', { name: 'Routing for dirt' }),
    ).getByRole('button', { name: 'Copy path' }),
  );
  await waitFor(() => expect(publishRig).toHaveBeenCalledTimes(1));
  expect(rigAudioCommand).toHaveBeenCalledWith(state, {
    kind: 'save',
    name: 'Two paths',
    working: true,
  });
  const request = vi.mocked(publishRig).mock.calls[0]![0];
  const next = JSON.parse(request.manifest_json) as RigDocument['manifest'];
  expect(request.source).toEqual({ kind: 'rig', id: 'rig' });
  expect(request.working).toBe(true);
  expect(
    next.oxidal!.graph.nodes.find((node) => node.id === 'dirt')?.bypassed,
  ).toBe(true);
  expect(
    next.oxidal!.graph.nodes.find((node) => node.id === 'merge-left')
      ?.inputGains?.[1],
  ).toBe(0.4);
});

it('copies a path into a third path through the routing tree (7.26)', async () => {
  const { manifest } = twoPaths();
  fireEvent.click(
    await within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).findByRole('button', { name: /^dirt(?: |$)/i }),
  );
  await openRouting();
  const routing = await screen.findByRole('group', {
    name: 'Routing for dirt',
  });
  expect(
    within(routing).getByRole('button', { name: 'Remove path' }),
  ).toBeVisible();
  // The selected path's level is set live on both channels when released.
  await typeLevel(2, String(HALF_DB));
  await waitFor(() =>
    expect(
      vi
        .mocked(rigAudioCommand)
        .mock.calls.filter(
          ([, action]) =>
            action.kind === 'control' &&
            action.command.target.kind === 'merge' &&
            Math.abs(action.command.value - 0.5) < 1e-6,
        )
        .map(([, action]) =>
          action.kind === 'control' && action.command.target.kind === 'merge'
            ? action.command.target.node
            : '',
        ),
    ).toEqual(['merge-left', 'merge-right']),
  );
  // Pan and polarity write the two sides separately (7.26).
  const merges = () =>
    vi
      .mocked(rigAudioCommand)
      .mock.calls.flatMap(([, action]) =>
        action.kind === 'control' && action.command.target.kind === 'merge'
          ? [[action.command.target.node, action.command.value]]
          : [],
      );
  vi.mocked(rigAudioCommand).mockClear();
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Path 2 pan' }), {
    key: 'Home',
  });
  await waitFor(() =>
    expect(merges()).toEqual([
      ['merge-left', 1],
      ['merge-right', 0],
    ]),
  );
  vi.mocked(rigAudioCommand).mockClear();
  fireEvent.click(screen.getByLabelText('Invert path 2 polarity'));
  await waitFor(() =>
    expect(merges()).toEqual([
      ['merge-left', -1],
      ['merge-right', -1],
    ]),
  );
  fireEvent.click(within(routing).getByRole('button', { name: 'Copy path' }));
  await waitFor(() => expect(publishRig).toHaveBeenCalled());
  const request = vi.mocked(publishRig).mock.calls[0]![0];
  const next = JSON.parse(request.manifest_json);
  // The source stays saved; the edited route is an unsaved working copy.
  expect(next.id).not.toBe(manifest.id);
  expect(request.working).toBe(true);
  expect(chainLanes(next.oxidal.graph)).toEqual([
    ['clean'],
    ['dirt'],
    [expect.stringMatching(/^effect-/)],
  ]);
  expect(
    next.oxidal.graph.nodes.find((n: { id: string }) => n.id === 'merge-left')
      .inputGains,
  ).toEqual([1, 1, 1]);
  // The split itself opens a dialog with every path's level and actions (7.28).
  closeTop();
  const open = await screen.findByRole('button', {
    name: /Split .*2 paths: path levels/,
  });
  fireEvent.click(open);
  const dialog = await screen.findByRole('dialog', { name: 'Split · 2 paths' });
  expect(
    within(dialog).getByRole('button', { name: 'Copy path 1' }),
  ).toBeVisible();
  expect(
    within(dialog).getByRole('button', { name: 'Remove path 2' }),
  ).toBeVisible();
  expect(
    within(dialog).getByRole('button', { name: '+ Add dry path' }),
  ).toBeVisible();
  // Phones draw the same canvas, scrolling sideways: a + in each gap of a
  // path offers Add effect or Split here for that place.
  narrow = true;
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
  const chain = await screen.findByRole('group', { name: 'Signal chain' });
  fireEvent.click(
    within(chain).getByRole('button', {
      name: 'Add or split on path 2 at position 2',
    }),
  );
  expect(
    await screen.findByRole('dialog', { name: 'Add a block' }),
  ).toBeVisible();
  narrow = false;
});

it('puts the first side back when the second side of a pan fails', async () => {
  const { state } = twoPaths();
  const merges = () =>
    vi
      .mocked(rigAudioCommand)
      .mock.calls.flatMap(([, action]) =>
        action.kind === 'control' && action.command.target.kind === 'merge'
          ? [[action.command.target.node, action.command.value]]
          : [],
      );
  fireEvent.click(
    await within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).findByRole('button', { name: /^dirt(?: |$)/i }),
  );
  await openRouting();
  vi.mocked(rigAudioCommand).mockClear();
  vi.mocked(rigAudioCommand).mockImplementation(async (_, action) => {
    if (
      action.kind === 'control' &&
      action.command.target.kind === 'merge' &&
      action.command.target.node === 'merge-right'
    )
      throw new Error('worker refused');
    return state;
  });
  await typeLevel(2, String(HALF_DB));
  // Left is set, right is refused, so left goes back to what it was.
  await waitFor(() =>
    expect(merges()).toEqual([
      ['merge-left', expect.closeTo(0.5, 6)],
      ['merge-right', expect.closeTo(0.5, 6)],
      ['merge-left', 1],
    ]),
  );
  expect(await screen.findByText(/the path is back as it was/)).toBeVisible();
});

it('ends on the last scene when several are tapped quickly', async () => {
  const state = setup('mine', [], true);
  const names = ['Clean', 'Crunch', 'Lead', 'Solo'];
  state.control!.scenes = {
    fade_ms: 15,
    scenes: names.map((name) => ({
      id: name,
      name,
      gains: [{ node: 'mix', port: 0, value: 1 }],
    })),
    branches: [],
  } as never;
  state.control!.scene = 'Clean';
  let live = state;
  let release = () => {};
  vi.mocked(rigAudioCommand).mockImplementation(async (_, action) => {
    if (action.kind !== 'scene') throw new Error('Unexpected rig command');
    if (action.command.scene === 'Crunch')
      await new Promise<void>((done) => (release = done));
    live = structuredClone(live);
    live.revision += 1;
    live.control!.scene = action.command.scene;
    vi.mocked(rigAudioState).mockResolvedValue(live);
    return live;
  });
  const pad = async (index: number) =>
    screen.findByRole('button', {
      name: `Scene ${index + 1}: ${names[index]}`,
    });
  await waitFor(async () => expect(await pad(1)).toBeEnabled());
  fireEvent.click(await pad(1));
  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledTimes(1));
  fireEvent.click(await pad(2));
  fireEvent.click(await pad(3));
  release();
  await waitFor(() =>
    expect(
      vi
        .mocked(rigAudioCommand)
        .mock.calls.map(
          ([, action]) => action.kind === 'scene' && action.command.scene,
        ),
    ).toEqual(['Crunch', 'Solo']),
  );
});
it('recalls a scene with every drafted level and effect setting, not only the first', async () => {
  // Update scene drafted two levels and one effect setting for Stage mix.
  sessionStorage.setItem(
    'oxidal.mixed.scene-draft',
    JSON.stringify({
      session: 'audio',
      gains: {
        'scene-2': [
          { node: 'mix', port: 0, value: 0.5 },
          { node: 'mix', port: 1, value: 0.25 },
        ],
      },
      controls: { 'scene-2': [{ node: 'fx', symbol: 'gain', value: 3 }] },
    }),
  );
  const state = setup('mine', [], true);
  const gains = [
    { node: 'mix', port: 0, value: 1 },
    { node: 'mix', port: 1, value: 1 },
  ];
  state.control!.scenes = {
    fade_ms: 15,
    scenes: [
      { id: 'scene-1', name: 'Clean', gains },
      { id: 'scene-2', name: 'Stage mix', gains },
    ],
    branches: [{ id: 'amp', name: 'Amp', gains: [gains[0]!] }],
  };
  state.control!.scene = 'scene-1';
  const control = (target: object) => ({
    target,
    label: 'Level',
    display: '',
    toggle: false,
    value: 1,
    minimum: 0,
    maximum: 4,
    integer: false,
    logarithmic: false,
  });
  state.control!.controls.push(
    control({ kind: 'merge', node: 'mix', port: 0 }) as never,
    control({ kind: 'merge', node: 'mix', port: 1 }) as never,
    control({ kind: 'lv2', node: 'fx', symbol: 'gain' }) as never,
  );
  // Like the engine: once a level differs from the saved scene, no scene is named.
  let live = state;
  vi.mocked(rigAudioCommand).mockImplementation(async (_, action) => {
    live = structuredClone(live);
    if (action.kind === 'scene') live.control!.scene = action.command.scene;
    if (action.kind === 'control') {
      live.control!.scene = null;
      live.control!.controls.find(
        (c) =>
          JSON.stringify(c.target) === JSON.stringify(action.command.target),
      )!.value = action.command.value;
    }
    vi.mocked(rigAudioState).mockResolvedValue(live);
    return live;
  });
  const pad = await screen.findByRole('button', { name: 'Scene 2: Stage mix' });
  await waitFor(() => expect(pad).toBeEnabled());
  fireEvent.click(pad);
  await waitFor(() =>
    expect(
      vi
        .mocked(rigAudioCommand)
        .mock.calls.map(([, action]) =>
          action.kind === 'control'
            ? [action.command.target, action.command.value]
            : action.kind,
        ),
    ).toEqual([
      'scene',
      [{ kind: 'merge', node: 'mix', port: 0 }, 0.5],
      [{ kind: 'merge', node: 'mix', port: 1 }, 0.25],
      [{ kind: 'lv2', node: 'fx', symbol: 'gain' }, 3],
    ]),
  );
});

it('turns a knob in the playing scene, or in every scene when asked', async () => {
  const target = { kind: 'lv2', node: 'dirt', symbol: 'wet_mix' } as const;
  const range = {
    minimum: 0,
    maximum: 4,
    integer: false,
    logarithmic: false,
  };
  const { state } = twoPaths(
    [
      {
        ...range,
        index: 0,
        symbol: 'wet_mix',
        name: 'Wet level',
        control: true,
        input: true,
        audio: false,
        output: false,
        toggled: false,
        latency: false,
        default: 0,
      },
    ],
    [
      {
        ...range,
        target,
        label: 'wet_mix',
        value: 0,
        display: '0',
        toggle: false,
        per_scene: true,
      },
    ],
  );
  const gains = [{ node: 'merge-left', port: 1, value: 1 }];
  const scene = (id: string, name: string, value: number) => ({
    id,
    name,
    gains,
    controls: [{ node: 'dirt', symbol: 'wet_mix', value }],
  });
  state.control!.scenes = {
    fade_ms: 15,
    scenes: [scene('scene-1', 'Clean', 0), scene('scene-2', 'Lead', 2)],
    branches: [{ id: 'amp', name: 'Amp', gains }],
  };
  state.control!.scene = 'scene-1';
  let live = state;
  vi.mocked(rigAudioCommand).mockImplementation(async (_, action) => {
    if (action.kind === 'control') {
      live = structuredClone(live);
      live.control!.revision++;
      live.control!.controls.find(
        (c) =>
          JSON.stringify(c.target) === JSON.stringify(action.command.target),
      )!.value = action.command.value;
      vi.mocked(rigAudioState).mockResolvedValue(live);
    }
    return live;
  });
  fireEvent.click(
    await within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).findByRole('button', { name: /^dirt(?: |$)/i }),
  );
  await openAllControls();
  const knob = await screen.findByRole('slider', { name: 'Wet level' });
  const sent = () =>
    vi
      .mocked(rigAudioCommand)
      .mock.calls.map(([, action]) => action)
      .filter((action) => action.kind === 'control')
      .map((action) => [action.command.value, action.command.scope]);
  fireEvent.keyDown(knob, { key: 'End' });
  await waitFor(() => expect(sent()).toEqual([[4, undefined]]));
  await waitFor(() => expect(knob).toHaveAttribute('aria-valuenow', '4'));
  closeTop();
  fireEvent.click(
    await screen.findByRole('button', { name: /^Changes: Clean only/ }),
  );
  fireEvent.click(await screen.findByRole('radio', { name: 'All scenes' }));
  await screen.findByRole('button', { name: /^Changes: all scenes/ });
  await openAllControls();
  fireEvent.keyDown(await screen.findByRole('slider', { name: 'Wet level' }), {
    key: 'Home',
  });
  await waitFor(() => expect(sent().at(-1)).toEqual([0, 'all_scenes']));
});

it('opens the shared LV2 panel and keeps a live adjustment on the selected node and port', async () => {
  const port = (
    symbol: string,
    extra: Partial<Lv2Plugin['ports'][number]> = {},
  ): Lv2Plugin['ports'][number] => ({
    index: 0,
    symbol,
    control: true,
    input: true,
    audio: false,
    output: false,
    integer: false,
    toggled: false,
    logarithmic: false,
    latency: false,
    minimum: 0,
    maximum: 4,
    default: 1,
    ...extra,
  });
  const control = (
    node: string,
    symbol: string,
    value: number,
  ): RigControl => ({
    target: { kind: 'lv2', node, symbol },
    label: symbol,
    value,
    display: String(value),
    minimum: 0,
    maximum: 4,
    integer: false,
    logarithmic: false,
    toggle: false,
  });
  const { state } = twoPaths(
    [
      port('wet_mix', { name: 'Wet level', unit: 'dB', display_priority: 5 }),
      port('hidden', { not_on_gui: true }),
      port('mode', {
        enumeration: true,
        scale_points: [
          { value: 0, label: 'Soft' },
          { value: 1, label: 'Bright' },
        ],
      }),
      port('catalog_only', { name: 'Catalog only' }),
    ],
    [
      control('clean', 'wet_mix', 1),
      control('dirt', 'wet_mix', 2),
      control('dirt', 'hidden', 1),
      control('dirt', 'mode', 0),
    ],
  );
  let live = state;
  vi.mocked(rigAudioCommand).mockImplementation(async (_state, action) => {
    if (action.kind === 'control') {
      const control = live.control!;
      live = {
        ...live,
        control: {
          ...control,
          revision: control.revision + 1,
          controls: control.controls.map((c) =>
            JSON.stringify(c.target) === JSON.stringify(action.command.target)
              ? {
                  ...c,
                  value: action.command.value,
                  display: String(action.command.value),
                }
              : c,
          ),
        },
      };
    }
    if (action.kind === 'restore_plugin_defaults') {
      const control = live.control!;
      live = {
        ...live,
        control: {
          ...control,
          revision: control.revision + 1,
          modified: true,
          controls: control.controls.map((c) =>
            c.target.kind === 'lv2' &&
            c.target.node === action.command.node &&
            c.target.symbol !== 'hidden'
              ? { ...c, value: 1, display: '1' }
              : c,
          ),
        },
      };
    }
    return live;
  });
  fireEvent.click(
    await within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).findByRole('button', { name: /^dirt(?: |$)/i }),
  );
  await openAllControls();
  const panel = await screen.findByRole('region', { name: 'Verb controls' });
  const adjust = within(panel).getByRole('slider', {
    name: 'Wet level',
  });
  expect(adjust).toHaveAttribute('aria-valuenow', '2');
  expect(within(panel).getByText('2 dB')).toBeVisible();
  expect(within(panel).queryByRole('slider', { name: 'Hidden' })).toBeNull();
  expect(within(panel).queryByText('Catalog only')).toBeNull();
  expect(rigAudioCommand).not.toHaveBeenCalled();

  fireEvent.keyDown(adjust, { key: 'ArrowRight' });
  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledTimes(1));
  expect(rigAudioCommand).toHaveBeenLastCalledWith(expect.anything(), {
    kind: 'control',
    command: {
      session: 'audio',
      expected_revision: 3,
      target: { kind: 'lv2', node: 'dirt', symbol: 'wet_mix' },
      value: 2.004,
    },
  });
  fireEvent.keyDown(adjust, { key: 'ArrowLeft' });
  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledTimes(2));
  expect(rigAudioCommand).toHaveBeenLastCalledWith(expect.anything(), {
    kind: 'control',
    command: {
      session: 'audio',
      expected_revision: 4,
      target: { kind: 'lv2', node: 'dirt', symbol: 'wet_mix' },
      value: 2,
    },
  });

  fireEvent.click(within(panel).getByRole('radio', { name: 'Bright' }));
  await waitFor(() =>
    expect(within(panel).getByRole('radio', { name: 'Bright' })).toBeChecked(),
  );
  expect(rigAudioCommand).toHaveBeenLastCalledWith(expect.anything(), {
    kind: 'control',
    command: {
      session: 'audio',
      expected_revision: 5,
      target: { kind: 'lv2', node: 'dirt', symbol: 'mode' },
      value: 1,
    },
  });
  fireEvent.click(within(panel).getByRole('switch', { name: 'dirt on' }));
  await waitFor(() =>
    expect(
      within(panel).getByRole('switch', { name: 'dirt on' }),
    ).not.toBeChecked(),
  );
  expect(rigAudioCommand).toHaveBeenLastCalledWith(expect.anything(), {
    kind: 'control',
    command: {
      session: 'audio',
      expected_revision: 6,
      target: { kind: 'bypass', node: 'dirt' },
      value: 1,
    },
  });

  fireEvent.click(
    within(panel).getByRole('button', { name: 'Restore factory defaults' }),
  );
  await waitFor(() =>
    expect(
      within(panel).getByRole('slider', { name: 'Wet level' }),
    ).toHaveAttribute('aria-valuenow', '1'),
  );
  expect(rigAudioCommand).toHaveBeenLastCalledWith(expect.anything(), {
    kind: 'restore_plugin_defaults',
    command: { session: 'audio', expected_revision: 7, node: 'dirt' },
  });
  expect(
    live.control!.controls.find(
      (c) =>
        c.target.kind === 'lv2' &&
        c.target.node === 'dirt' &&
        c.target.symbol === 'hidden',
    )?.value,
  ).toBe(1);

  closeTop();
  fireEvent.click(
    await within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).findByRole('button', { name: /^clean(?: |$)/i }),
  );
  await openAllControls();
  const other = await screen.findByRole('region', { name: 'Verb controls' });
  expect(
    within(other).getByRole('slider', { name: 'Wet level' }),
  ).toHaveAttribute('aria-valuenow', '1');
  expect(within(other).getByRole('switch', { name: 'clean on' })).toBeChecked();
});

it('shows live symbol controls when discovery is unavailable', async () => {
  twoPaths(
    [],
    [
      {
        target: { kind: 'lv2', node: 'dirt', symbol: 'wet_mix' },
        label: 'wet_mix',
        value: 0.625,
        display: '0.625',
        minimum: 0,
        maximum: 1,
        integer: false,
        logarithmic: false,
        toggle: false,
      },
    ],
  );
  vi.mocked(installedLv2).mockRejectedValue(new Error('Catalog unavailable'));
  fireEvent.click(
    await within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).findByRole('button', { name: /^dirt(?: |$)/i }),
  );
  await openAllControls();
  const panel = await screen.findByRole('region', { name: 'dirt controls' });
  expect(
    within(panel).getByRole('slider', { name: 'Wet mix' }),
  ).toHaveAttribute('aria-valuenow', '0.625');
  expect(within(panel).queryByText(/factory defaults/)).toBeNull();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('says what a save kept, and what is still playing', async () => {
  const state = setup();
  await openSaveCopy();
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'My stage sound' },
  });
  const save = {
    source_session: state.control!.session,
    source_control_revision: state.control!.revision,
    running: false,
    saved_revision: 'c'.repeat(64),
    error: null,
  };
  // A scene changed after the save: the copy still holds everything.
  vi.mocked(rigAudioCommand).mockResolvedValue({
    ...state,
    control: {
      ...state.control!,
      revision: state.control!.revision + 1,
      modified: true,
    },
    save: { ...save, holds_playing: true },
  } as never);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const said = await screen.findByText(
    'Saved as “My stage sound” in Mine and the set list. “Test rig” is still playing.',
  );
  expect(said).toBeVisible();
  expect(screen.queryByText('Unsaved')).toBeNull();
});

it('keeps live edits after saving an independent copy and reloads only on explicit Discard', async () => {
  const state = setup();
  state.control!.modified = true;
  state.save = {
    copy_id: 'independent-copy',
    source_session: state.control!.session,
    source_control_revision: state.control!.revision,
    running: false,
    saved_revision: 'c'.repeat(64),
    error: null,
  };
  const bar = await screen.findByRole('toolbar', { name: 'Chain tools' });
  const changes = await within(bar).findByRole('button', { name: 'Changes' });
  const open = async () => {
    if (changes.getAttribute('aria-expanded') !== 'true')
      fireEvent.click(changes);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Discard all changes…' }),
    );
    return screen.findByRole('dialog', { name: 'Discard live edits?' });
  };
  const cancel = await open();
  fireEvent.click(within(cancel).getByRole('button', { name: 'Keep editing' }));
  expect(rigAudioCommand).not.toHaveBeenCalled();
  const confirm = await open();
  fireEvent.click(
    within(confirm).getByRole('button', { name: 'Discard edits and reload' }),
  );
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledExactlyOnceWith(state, {
      kind: 'discard_changes',
    }),
  );
});

it('keeps a delayed bypass reply on the original block after selecting another block', async () => {
  const { state } = twoPaths();
  const command = vi.mocked(rigAudioCommand);
  let reply!: (value: typeof state) => void;
  command.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        reply = resolve;
      }),
  );

  fireEvent.click(
    await within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).findByRole('button', { name: /^dirt(?: |$)/i }),
  );
  fireEvent.click(await screen.findByRole('switch', { name: 'dirt on' }));
  await waitFor(() => expect(command).toHaveBeenCalledTimes(1));
  expect(command.mock.calls[0]?.[1]).toMatchObject({
    kind: 'control',
    command: { target: { kind: 'bypass', node: 'dirt' }, value: 1 },
  });
  fireEvent.click(
    within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).getByRole('button', { name: /^clean(?: |$)/i }),
  );
  expect(await screen.findByRole('switch', { name: 'clean on' })).toBeChecked();

  const control = state.control!;
  const next = {
    ...state,
    control: {
      ...control,
      revision: control.revision + 1,
      controls: control.controls.map((item) =>
        item.target.kind === 'bypass' && item.target.node === 'dirt'
          ? { ...item, value: 1 }
          : item,
      ),
    },
  };
  vi.mocked(rigAudioState).mockResolvedValue(next);
  await act(async () => reply(next));
  expect(screen.getByRole('switch', { name: 'clean on' })).toBeChecked();
  fireEvent.click(
    within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).getByRole('button', { name: /^dirt(?: |$)/i }),
  );
  expect(
    await screen.findByRole('switch', { name: 'dirt on' }),
  ).not.toBeChecked();
  expect(command).toHaveBeenCalledTimes(1);
});

it('on a wide screen shows the selected block as one box and opens every control in a sheet', async () => {
  // A wide screen: the phone query does not match.
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  const control = (
    node: string,
    symbol: string,
    value: number,
  ): RigControl => ({
    target: { kind: 'lv2', node, symbol },
    label: symbol,
    value,
    display: String(value),
    minimum: 0,
    maximum: 4,
    integer: false,
    logarithmic: false,
    toggle: false,
  });
  twoPaths(
    [
      {
        index: 0,
        symbol: 'wet_mix',
        name: 'Wet level',
        control: true,
        input: true,
        audio: false,
        output: false,
        integer: false,
        toggled: false,
        logarithmic: false,
        latency: false,
        minimum: 0,
        maximum: 4,
        default: 1,
      },
    ],
    [control('clean', 'wet_mix', 1), control('dirt', 'wet_mix', 2)],
  );
  fireEvent.click(
    await within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).findByRole('button', { name: /^dirt(?: |$)/i }),
  );
  const box = await screen.findByRole('region', { name: 'dirt controls' });
  expect(within(box).getByText(/Block on/)).toBeVisible();
  const all = within(box).getByRole('button', { name: /^All controls/ });
  fireEvent.click(all);
  const sheet = await screen.findByRole('dialog', { name: 'dirt' });
  expect(within(sheet).getByRole('button', { name: 'Done' })).toBeVisible();
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'dirt' })).toBeNull(),
  );
});

it('lists what changed since saved, undoes one line and hears the saved sound', async () => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  const wet = (node: string, value: number): RigControl => ({
    target: { kind: 'lv2', node, symbol: 'wet_mix' },
    label: 'wet_mix',
    value,
    display: `${value} dB`,
    minimum: 0,
    maximum: 4,
    integer: false,
    logarithmic: false,
    toggle: false,
  });
  const { state } = twoPaths(
    [
      {
        index: 0,
        symbol: 'wet_mix',
        name: 'Wet level',
        control: true,
        input: true,
        audio: false,
        output: false,
        integer: false,
        toggled: false,
        logarithmic: false,
        latency: false,
        minimum: 0,
        maximum: 4,
        default: 1,
      },
    ],
    [wet('clean', 1), { ...wet('dirt', 2), saved: 1 }],
  );
  state.control!.modified = true;
  vi.mocked(rigAudioCommand).mockImplementation(async () => state);
  const bar = await screen.findByRole('toolbar', { name: 'Chain tools' });
  fireEvent.click(await within(bar).findByRole('button', { name: '1 change' }));
  const list = await screen.findByRole('list', { name: 'Changes list' });
  expect(list).toHaveTextContent(/dirt · Wet mix 1 dB → 2 dB/);
  fireEvent.click(
    within(list).getByRole('button', { name: /^Undo: dirt · Wet mix/ }),
  );
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(expect.anything(), {
      kind: 'control',
      command: expect.objectContaining({
        target: { kind: 'lv2', node: 'dirt', symbol: 'wet_mix' },
        value: 1,
      }),
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Discard all changes…' }));
  const discard = await screen.findByRole('dialog', {
    name: 'Discard live edits?',
  });
  expect(discard).toBeVisible();
  fireEvent.click(
    within(discard).getByRole('button', { name: 'Keep editing' }),
  );
  expect(rigAudioCommand).toHaveBeenCalledTimes(1);
});

it('keeps every quick mixer move, and keeps the mixer open meanwhile', async () => {
  const { state } = twoPaths(
    [],
    ['left', 'right'].map((side) => ({
      target: { kind: 'merge', node: `merge-${side}`, port: 0 },
      label: 'Level',
      display: '100%',
      toggle: false,
      value: 1,
      minimum: 0,
      maximum: 4,
      integer: false,
      logarithmic: false,
    })),
  );
  let live = state;
  const waiting: (() => void)[] = [];
  vi.mocked(rigAudioCommand).mockImplementation(async (_state, action) => {
    if (action.kind !== 'control') throw new Error('Unexpected rig command');
    await new Promise<void>((done) => waiting.push(done));
    live = structuredClone(live);
    live.revision += 1;
    live.control!.revision += 1;
    live.control!.controls.find(
      (c) => JSON.stringify(c.target) === JSON.stringify(action.command.target),
    )!.value = action.command.value;
    vi.mocked(rigAudioState).mockResolvedValue(live);
    return live;
  });
  const mixer = await screen.findByRole('button', { name: /path levels$/ });
  await waitFor(() => expect(mixer).toBeEnabled());
  fireEvent.click(mixer);
  await typeLevel(1, '-2');
  await waitFor(() => expect(waiting).toHaveLength(1));
  // The first move is still on its way to the device.
  await typeLevel(2, '-6');
  await typeLevel(2, '-4');
  const timer = window.setInterval(() => waiting.shift()?.(), 5);
  const heard = (side: string, port: number) =>
    live.control!.controls.find(
      (c) =>
        c.target.kind === 'merge' &&
        c.target.node === `merge-${side}` &&
        c.target.port === port,
    )!.value;
  await waitFor(() => {
    for (const side of ['left', 'right']) {
      expect(heard(side, 0)).toBeCloseTo(10 ** (-2 / 20), 3);
      expect(heard(side, 1)).toBeCloseTo(10 ** (-4 / 20), 3);
    }
  });
  window.clearInterval(timer);
});

it('leaves factory controls on their saved baseline and undoes both sides of a real path mix', async () => {
  const { state, manifest } = twoPaths();
  manifest.extensions['urn:oxidal:authoring'].origin = 'oxidal_example';
  const phantom = {
    ...state.control!.controls[0]!,
    target: { kind: 'merge', node: 'scene-feed-0-0', port: 0 } as const,
    value: Math.fround(0.7),
    saved: 0.7,
  };
  const rig = state.control!;
  rig.controls.push(phantom);

  let readback = state;
  vi.mocked(rigAudioCommand).mockImplementation(async (_state, action) => {
    if (action.kind !== 'control') throw new Error('Unexpected rig command');
    const controls = readback.control!.controls.map((control) => {
      if (
        JSON.stringify(control.target) !== JSON.stringify(action.command.target)
      )
        return control;
      return {
        ...control,
        value: Math.fround(action.command.value),
        saved: action.command.value === 1 ? undefined : 1,
      };
    });
    readback = {
      ...readback,
      revision: readback.revision + 1,
      control: { ...rig, revision: readback.control!.revision + 1, controls },
    };
    return readback;
  });

  const bar = await screen.findByRole('toolbar', { name: 'Chain tools' });
  expect(within(bar).queryByRole('button', { name: /changes?$/ })).toBeNull();
  fireEvent.click(
    await within(
      await screen.findByRole('group', { name: 'Signal chain' }),
    ).findByRole('button', { name: /^dirt(?: |$)/i }),
  );
  await openRouting();
  await typeLevel(2, '-2');
  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledTimes(2));
  closeTop();

  fireEvent.click(await within(bar).findByRole('button', { name: '1 change' }));
  const changes = await screen.findByRole('list', { name: 'Changes list' });
  expect(within(changes).getAllByRole('listitem')).toHaveLength(1);
  const undo = within(changes).getByRole('button', {
    name: /^Undo: Path 2 mix/,
  });
  expect(undo).toHaveAccessibleName(/0\.0 dB.*-2\.0 dB/);
  fireEvent.click(undo);
  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledTimes(4));
  expect(
    vi
      .mocked(rigAudioCommand)
      .mock.calls.slice(2)
      .map(([, action]) => action),
  ).toEqual(
    ['left', 'right'].map((side) => ({
      kind: 'control',
      command: expect.objectContaining({
        target: { kind: 'merge', node: `merge-${side}`, port: 1 },
        value: 1,
      }),
    })),
  );
  await waitFor(() =>
    expect(within(bar).queryByRole('button', { name: '1 change' })).toBeNull(),
  );
  expect(playScenes).not.toHaveBeenCalled();
});

it('switches to the saved sound and back to the edits', async () => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  const wet = (node: string, value: number): RigControl => ({
    target: { kind: 'lv2', node, symbol: 'wet_mix' },
    label: 'wet_mix',
    value,
    display: `${value} dB`,
    minimum: 0,
    maximum: 4,
    integer: false,
    logarithmic: false,
    toggle: false,
  });
  const { state } = twoPaths(
    [
      {
        index: 0,
        symbol: 'wet_mix',
        name: 'Wet level',
        control: true,
        input: true,
        audio: false,
        output: false,
        integer: false,
        toggled: false,
        logarithmic: false,
        latency: false,
        minimum: 0,
        maximum: 4,
        default: 1,
      },
    ],
    [wet('clean', 1), { ...wet('dirt', 2), saved: 1 }],
  );
  state.control!.modified = true;
  let live = state;
  vi.mocked(rigAudioCommand).mockImplementation(async (_state, action) => {
    if (action.kind === 'control') {
      const control = live.control!;
      live = {
        ...live,
        control: {
          ...control,
          revision: control.revision + 1,
          controls: control.controls.map((c) =>
            JSON.stringify(c.target) === JSON.stringify(action.command.target)
              ? {
                  ...c,
                  value: action.command.value,
                  display: `${action.command.value} dB`,
                  // The device reports the saved value only while it differs.
                  saved:
                    action.command.value === 1 ? undefined : (c.saved ?? 1),
                }
              : c,
          ),
        },
      };
    }
    return live;
  });
  const bar = await screen.findByRole('toolbar', { name: 'Chain tools' });
  fireEvent.click(await within(bar).findByRole('radio', { name: 'Saved' }));
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenLastCalledWith(expect.anything(), {
      kind: 'control',
      command: expect.objectContaining({
        target: { kind: 'lv2', node: 'dirt', symbol: 'wet_mix' },
        value: 1,
      }),
    }),
  );
  expect(await screen.findByText(/hearing the saved sound/)).toBeVisible();
  fireEvent.click(within(bar).getByRole('radio', { name: 'Edited' }));
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenLastCalledWith(expect.anything(), {
      kind: 'control',
      command: expect.objectContaining({
        target: { kind: 'lv2', node: 'dirt', symbol: 'wet_mix' },
        value: 2,
      }),
    }),
  );
});

it('lists nothing when the device reports no saved values that differ', async () => {
  const { state } = twoPaths(
    [
      {
        index: 0,
        symbol: 'wet_mix',
        name: 'Wet level',
        control: true,
        input: true,
        audio: false,
        output: false,
        integer: false,
        toggled: false,
        logarithmic: false,
        latency: false,
        minimum: 0,
        maximum: 4,
        default: 1,
      },
    ],
    [
      {
        target: { kind: 'lv2', node: 'dirt', symbol: 'wet_mix' },
        label: 'wet_mix',
        value: 2,
        display: '2 dB',
        minimum: 0,
        maximum: 4,
        integer: false,
        logarithmic: false,
        toggle: false,
      },
    ],
  );
  state.control!.modified = true;
  state.control!.scenes = {
    fade_ms: 15,
    branches: [],
    scenes: [
      {
        id: 'lead',
        name: 'Lead',
        gains: [],
        controls: [{ node: 'dirt', symbol: 'wet_mix', value: 2 }],
      },
    ],
  };
  state.control!.scene = 'lead';
  expect(
    await screen.findByRole('button', { name: 'Scene 1: Lead' }),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: /^\d+ changes?$/ })).toBeNull();
});

it.each(['revision', 'session', 'scene'])(
  'retries an edit only for a newer revision within the same session and scene (%s changed)',
  async (change) => {
    const state = setup();
    const moved = {
      ...state,
      revision: 9,
      control: {
        ...state.control!,
        revision: 12,
        ...(change === 'session'
          ? { session: 'reopened' }
          : change === 'scene'
            ? { scene: 'lead' }
            : {}),
      },
    };
    state.control!.authoring = [
      {
        node: 'amp',
        status: {
          can_undo: true,
          can_redo: false,
          layout: { left: [], right: [], stereo: false },
          settings: [],
        },
      },
    ] as NonNullable<typeof state.control>['authoring'];
    vi.mocked(rigAudioCommand)
      .mockImplementationOnce(async () => {
        // The conflict happens on submit, after any number of normal polls.
        vi.mocked(rigAudioState).mockResolvedValue(moved as never);
        throw new Error('rig_audio_state_conflict; refresh status');
      })
      .mockResolvedValueOnce(moved as never);

    const bar = await screen.findByRole('toolbar', { name: 'Chain tools' });
    fireEvent.click(
      await within(bar).findByRole('button', { name: 'Changes' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Undo edit' }));
    if (change !== 'revision') {
      await screen.findByText(
        /Could not update the rig. Something changed on the device/,
      );
      expect(rigAudioCommand).toHaveBeenCalledTimes(1);
      return;
    }
    await waitFor(() =>
      expect(rigAudioCommand).toHaveBeenLastCalledWith(moved, {
        kind: 'authoring',
        command: {
          session: 'audio',
          expected_revision: 12,
          node: 'amp',
          action: { kind: 'undo' },
        },
      }),
    );
    expect(screen.queryByText(/Could not update the rig/)).toBeNull();
  },
);

it('keeps Focus live control edits on the same TONE3000 worker until explicit save', async () => {
  const state = setup('tone3000');
  cleanup();
  const { result } = renderHook(() =>
    useMixedRigSession({
      connected: true,
      focus: true,
      otherPlaying: false,
      onPlaying: () => {},
      onPresent: () => {},
    }),
  );
  await waitFor(() => expect(result.current.sourceOrigin).toBe('tone3000'));
  for (const value of [0.35, 0.8]) {
    const before = result.current.current.current!;
    const control = before.control!;
    const target = control.controls[0]!.target;
    const after = {
      ...before,
      revision: before.revision + 1,
      control: {
        ...control,
        modified: true,
        revision: control.revision + 1,
        controls: control.controls.map((c, i) => (i ? c : { ...c, value })),
      },
    };
    vi.mocked(rigAudioCommand).mockResolvedValueOnce(after);
    vi.mocked(rigAudioState).mockResolvedValue(after);
    await act(async () => {
      await result.current.command({
        kind: 'control',
        command: {
          session: control.session,
          expected_revision: control.revision,
          target,
          value,
        },
      });
    });
    expect(result.current.current.current?.control?.session).toEqual(
      state.control!.session,
    );
    expect(result.current.current.current?.control?.controls[0]?.value).toEqual(
      value,
    );
  }
  expect(
    vi.mocked(rigAudioCommand).mock.calls.map(([, action]) => action.kind),
  ).toEqual(['control', 'control']);
  expect(playScenes).not.toHaveBeenCalled();
  expect(result.current.view?.changed).toBe(true);
});

it('closes the + chooser when another preset starts playing', async () => {
  const { state, manifest } = twoPaths();
  vi.mocked(rigDocument).mockImplementation(
    async (revision) =>
      ({
        revision,
        manifest:
          revision === 'other'
            ? { ...manifest, id: 'another-preset' }
            : manifest,
      }) as never,
  );
  narrow = true;
  const chain = await screen.findByRole('group', { name: 'Signal chain' });
  fireEvent.click(
    await within(chain).findByRole('button', {
      name: 'Add or split on path 2 at position 1',
    }),
  );
  expect(
    await screen.findByRole('dialog', { name: 'Add a block' }),
  ).toBeVisible();
  // Another tab or a footswitch opens a different preset meanwhile: the +
  // belonged to the old one, so its choice closes instead of adding there.
  const other = {
    ...state,
    revision: 4,
    configured: { ...state.configured!, revision: 'other' },
    control: { ...state.control!, source_revision: 'other', revision: 5 },
  } as typeof state;
  vi.mocked(rigAudioState).mockResolvedValue(other);
  vi.mocked(rigAudioCommand).mockResolvedValue(other);
  await waitFor(
    () =>
      expect(
        screen.queryByRole('dialog', { name: 'Add a block' }),
      ).not.toBeInTheDocument(),
    { timeout: 5000 },
  );
  narrow = false;
});

it('opens Gig Mode from Focus and restores the same editor without sending an audio command', async () => {
  setup('mine', [], false, false, {}, vi.fn(), true);
  const enter = await screen.findByRole('button', { name: 'Gig Mode' });
  await waitFor(() => expect(enter).toBeEnabled());
  fireEvent.click(enter);
  const stage = await screen.findByRole('region', { name: 'Gig Mode' });
  expect(within(stage).getByText('Single sound')).toBeVisible();
  fireEvent.click(within(stage).getByText('Rig'));
  expect(
    await screen.findByRole('region', { name: 'Focus rig' }),
  ).toBeVisible();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('saves a Rig scene note without changing the sound', async () => {
  const state = setup('mine', [], true);
  state.control!.scenes = {
    fade_ms: 15,
    branches: [],
    scenes: [
      { id: 'clean', name: 'Clean', gains: [] },
      { id: 'lead', name: 'Lead', gains: [] },
    ],
  };
  state.control!.scene = 'clean';
  fireEvent.click(await sceneOption('Scene note'));
  const input = await screen.findByDisplayValue('Intro');
  fireEvent.change(input, { target: { value: 'Pick softly' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
  await waitFor(() =>
    expect(sceneNotes).toHaveBeenCalledWith(
      state.configured!.revision,
      undefined,
      { expected: 'old', scene: 'clean', text: 'Pick softly' },
    ),
  );
  expect(rigAudioCommand).not.toHaveBeenCalled();
  expect(publishRig).not.toHaveBeenCalled();
});

it('preset load latency confirms startup before the ordinary poll, then backs off', async () => {
  const state = setup();
  cleanup();
  vi.useFakeTimers();
  try {
    const { result, unmount } = renderHook(() =>
      useMixedRigSession({
        connected: true,
        onPlaying: () => {},
        onPresent: () => {},
        otherPlaying: false,
      }),
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    const initial = vi.mocked(rigAudioState).mock.calls.length;
    const starting = {
      ...state,
      phase: 'starting' as const,
      revision: 3,
      control: null,
    };
    act(() => result.current.accept(starting));
    const ready = { ...state, revision: 4 };
    vi.mocked(rigAudioState).mockResolvedValue(ready);
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(result.current.current.current?.phase).toBe('running');
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(rigAudioState).toHaveBeenCalledTimes(initial + 1);
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(rigAudioState).toHaveBeenCalledTimes(initial + 2);
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(rigAudioState).toHaveBeenCalledTimes(initial + 2);
  } finally {
    vi.useRealTimers();
  }
});

it.each([false, true])(
  'preset load latency uses a prepared switch reply or reads once if lost (lost: %s)',
  async (lost) => {
    const state = setup('mine', [
      { revision: 'next', name: 'Other', modified: false, error: null },
    ]);
    state.configured!.stream = { input: { sample_rate: 48000 } } as never;
    cleanup();
    const { result } = renderHook(() =>
      useMixedRigSession({
        connected: true,
        onPlaying: () => {},
        onPresent: () => {},
        otherPlaying: false,
      }),
    );
    await waitFor(() => expect(result.current.view).toBeTruthy());
    const switched = {
      ...state,
      revision: state.revision + 1,
      configured: { ...state.configured!, revision: 'next' },
      control: {
        ...state.control!,
        session: 'next-worker',
        source_revision: 'next',
      },
    };
    vi.mocked(rigAudioState)
      .mockClear()
      .mockResolvedValueOnce(state)
      .mockResolvedValue(switched);
    if (lost)
      vi.mocked(rigAudioCommand).mockRejectedValueOnce(
        new TypeError('Failed to fetch'),
      );
    else vi.mocked(rigAudioCommand).mockResolvedValueOnce(switched);
    await act(async () =>
      result.current.choose({
        kind: 'scenes',
        name: 'Other',
        origin: 'mine',
        revision: 'next',
        topology: 'serial',
        scenes: [],
        nativeInstances: 1,
        lv2Instances: 0,
      }),
    );
    expect(rigAudioCommand).toHaveBeenCalledOnce();
    expect(rigAudioState).toHaveBeenCalledTimes(lost ? 2 : 1);
    expect(result.current.revision).toBe('next');
  },
);
