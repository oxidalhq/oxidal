// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import AxeBuilder from '@axe-core/playwright';
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Lv2Plugin, Preset } from '../src/api';
import { allFactoryRecipes } from '../src/factoryCatalog';
import { buildFactoryRecipe, factoryRoles } from '../src/factoryRecipes';
import type { RigNativeSource } from '../src/generated/contract';
import { chainRoute } from '../src/rigChain';
import { lv2Effect, type NativeDraft, sceneRig } from '../src/rigDraft';
import { buildRoute, type Route } from '../src/rigRoute';
import { addSceneEffect } from '../src/sceneEdit';
import { readScenes } from '../src/sceneFormat';
import {
  expectSettingsSection,
  expectWorkspaceSection,
  goTo,
  openCapsule,
  openComposer,
  openImportedTone3000,
  openSounds,
  openTool,
  rigButton,
  saveCopyButton,
  selectSettingsSection,
  selectWorkspaceSection,
  setDisplayMode,
  stopAudio,
  useClassicNavigation,
  useTreeChain,
} from './display';
import { savedRigs } from './savedRigs';

// The Linux null worker owns PCM, but its synthetic endpoint does not exist
// in the host ALSA inventory. Only stand in for that hardware probe.
async function qualifyAudioProbe(page: Page) {
  await page.route('**/api/v1/audio/probe', (route) => {
    const configuration = route.request().postDataJSON();
    if (configuration.endpoint !== 'hw:CARD=Qualification,DEV=0')
      return route.fallback();
    return route.fulfill({
      json: {
        configuration,
        buffer_frames: configuration.period_frames * configuration.periods,
        streaming_available: false,
      },
    });
  });
}

async function keepAudioSettings(page: Page) {
  const confirmation = page.getByRole('dialog', {
    name: 'Keep this audio setting?',
  });
  const keep = confirmation.getByRole('button', { name: 'Keep', exact: true });
  await expect(keep).toBeEnabled();
  await keep.click();
  await expect(confirmation).not.toBeVisible();
}

const fixtures = new URL(
  '../../../crates/oxidal-presets/tests/fixtures/',
  import.meta.url,
);

async function chooseSelectValue(page: Page, trigger: Locator, value: string) {
  const option = page
    .getByRole('option')
    .and(page.locator(`[data-value=${JSON.stringify(value)}]`));
  // On touch layouts, a mouse hovering over the scroll arrow can move the
  // last option between pointer down and pointer up. Use a real tap there.
  if (test.info().project.use.hasTouch) {
    await trigger.tap();
    await option.tap();
  } else {
    await trigger.click();
    await option.click();
  }
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
}

/** Mock provider transport only; assets and workers remain real. */
async function routeProviderModels(
  page: Page,
  modelRoot: string,
  downloadDelay = () => 0,
) {
  const fixtures = readdirSync(modelRoot)
    .filter((id) => /^[0-9a-f]{64}$/.test(id))
    .map((id) => ({
      id,
      metadata: JSON.parse(
        readFileSync(join(modelRoot, id, 'metadata.json'), 'utf8'),
      ),
    }));
  await page.route('**/api/v1/tone3000/tones?*', (route) =>
    route.fulfill({
      json: {
        data: fixtures.map(({ metadata: m }) => ({
          id: m.tone_id,
          title: m.title,
          format: m.format,
          gear: m.format === 'nam' ? 'amp' : 'cab',
          license: 'Test fixture',
          models_count: 1,
          a2_models_count: m.format === 'nam' ? 1 : 0,
          url: 'https://www.tone3000.com',
          user: { username: 'fixture' },
        })),
        page: 1,
        total_pages: 1,
      },
    }),
  );
  await page.route('**/api/v1/tone3000/models?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const m = fixtures.find(
      (f) => String(f.metadata.tone_id) === params.get('tone_id'),
    )!.metadata;
    expect(params.get('architecture')).toBe(m.format === 'nam' ? '2' : 'any');
    return route.fulfill({
      json: {
        data: [
          {
            id: m.model_id,
            tone_id: m.tone_id,
            name: m.name,
            size: null,
            architecture_version: m.format === 'nam' ? '2' : null,
          },
        ],
        page: 1,
        total_pages: 1,
      },
    });
  });
  await page.route('**/api/v1/tone3000/stage', async (route) => {
    const selected = route.request().postDataJSON();
    const fixture = fixtures.find(
      (f) =>
        f.metadata.tone_id === selected.tone_id &&
        f.metadata.model_id === selected.model_id,
    )!;
    expect(fixture).toBeTruthy();
    const m = fixture.metadata;
    const delay = downloadDelay();
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    await route.fulfill({
      json: {
        id: fixture.id,
        tone_id: m.tone_id,
        model_id: m.model_id,
        title: m.title,
        name: m.name,
        sha256: m.sha256,
      },
    });
  });
  return fixtures;
}

/** Exercise the real paged library instead of assuming the saved hash sorts first. */
async function expandMappings(midi: Locator) {
  const summary = midi.getByText('Assignments', { exact: true });
  if (!(await summary.evaluate((el) => el.closest('details')?.open)))
    await summary.click();
}

async function playSavedRig(page: Page, name: string) {
  const library = page.getByRole('region', {
    name: 'Saved rigs',
    exact: true,
  });
  const back = page.getByRole('button', { name: /Back to Library/ });
  await expect(library.or(back).first()).toBeVisible();
  if (await back.isVisible()) await back.click();
  await expect(library).toBeVisible();
  const play = library.getByRole('button', {
    name: `Play ${name}`,
    exact: true,
  });
  await findSavedRig(library, play);
  await play.click();
}

async function findSavedRig(library: Locator, target: Locator) {
  const more = library.getByRole('button', { name: 'Load more', exact: true });
  await expect(target.or(more).first()).toBeVisible();
  while ((await target.count()) === 0) {
    const rows = library.getByRole('button', { name: /^Play(?:ing)? / });
    const before = await rows.count();
    await more.click();
    await expect.poll(() => rows.count()).toBeGreaterThan(before);
  }
}

/** Save completion belongs to this working session and acknowledged request. */
async function saveMixedRig(
  page: Page,
  request: APIRequestContext,
  form: Locator,
) {
  const current = await (await request.get('/api/v1/rig-audio')).json();
  const acknowledged = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/rig-audio') &&
      response.request().method() === 'POST' &&
      response.request().postDataJSON()?.action?.kind === 'save',
  );
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  const response = await acknowledged;
  expect(response.ok()).toBe(true);
  const accepted = (await response.json()).save;
  expect(accepted.source_session).toBe(current.control.session);
  let revision = '';
  await expect
    .poll(
      async () => {
        const state = await (await request.get('/api/v1/rig-audio')).json();
        const save = state.save;
        revision =
          save?.source_session === current.control.session &&
          save?.source_control_revision === accepted.source_control_revision
            ? (save.saved_revision ?? '')
            : '';
        return revision;
      },
      { timeout: 30000 },
    )
    .not.toBe('');
  return revision;
}

test('rig controls follow the actual session without example effects', async ({
  page,
  request,
}, info) => {
  await useClassicNavigation(page);
  // Rotations and full-page pictures take most of 30 s on the e-paper project.
  test.setTimeout(60000);
  // Presentation contract fixture; the real worker lifecycle below verifies the same boundary.
  const baseline = await (await request.get('/api/v1/audio')).json();
  let audio = {
    ...baseline,
    phase: 'stopped',
    controls: [],
    configured: null,
    preset_name: null,
  };
  let saves = 0;
  await page.route('**/api/v1/audio', async (route) => {
    if (route.request().method() === 'POST') {
      const command = route.request().postDataJSON();
      expect(command.action.kind).toBe('save_copy');
      expect(command.action.name).toBe('My live sound');
      expect(command.session).toBe(audio.session);
      expect(command.expected_revision).toBe(audio.revision);
      saves++;
      audio = {
        ...audio,
        revision: audio.revision + 1,
        saved_copy: 'a'.repeat(64),
      };
    }
    await route.fulfill({ json: audio });
  });
  await page.goto('/#rig');
  await expect(
    page.getByRole('heading', { name: 'Audio stopped', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Quick controls', { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByLabel('Example preset', { exact: true })).toHaveCount(
    0,
  );
  await expect(page.locator('[data-testid^="block-"]')).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Browse presets', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Library', exact: true }),
  ).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search presets' }).fill('Bogner');
  await goTo(page, 'Rig');
  await page.goBack();
  await expect(
    page.getByRole('searchbox', { name: 'Search presets' }),
  ).toHaveValue('Bogner');
  await goTo(page, 'Rig');
  audio = {
    ...audio,
    phase: 'running',
    preset_name: 'Amp only',
    controls: [
      {
        target: 'outputLevel',
        label: 'Output',
        display: '0 dB',
        value: 0.5,
        toggle: false,
      },
      {
        target: 'block:amp-one:enabled',
        label: 'My amp · enabled',
        display: 'On',
        value: 1,
        toggle: true,
      },
      {
        target: 'block:amp-one:inputGain',
        label: 'My amp · left · inputGain',
        display: '-3 dB',
        value: 0.4375,
        toggle: false,
      },
    ],
  };
  const rig = page.getByRole('region', { name: 'Sounding rig' });
  await expect(rig).toBeVisible();
  await expect(page.getByTestId('active-preset')).toHaveText('Amp only');
  await expect(rig.locator('[data-slot="chain-block"]')).toHaveCount(1);
  await rig
    .getByRole('button', { name: /^My amp TONE3000 · Model(?: |$)/ })
    .click();
  // A phone's editor also draws the value as a graph point; the quick
  // control is the last slider of that name, in the parameter list.
  const selectedControl = page
    .getByRole('slider', { name: /(?:My amp )?Input gain/ })
    .last();
  const phone = page.viewportSize()!.width < 768;
  const closePhoneEditor = async () => {
    if (phone) await page.keyboard.press('Escape');
  };
  const reopenPhoneEditor = async () => {
    if (phone)
      await rig
        .getByRole('button', { name: /^My amp TONE3000 · Model(?: |$)/ })
        .click();
  };
  await expect(selectedControl).toBeVisible();
  await expect(page.getByText(/delay|reverb/i)).toHaveCount(0);
  await expect(selectedControl).toBeInViewport();
  await closePhoneEditor();
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Display');
  await goTo(page, 'Rig');
  await reopenPhoneEditor();
  await expect(selectedControl).toBeVisible();
  await closePhoneEditor();
  await goTo(page, 'Settings');
  await expectSettingsSection(page, 'Display');
  await goTo(page, 'Rig');
  await reopenPhoneEditor();
  await page.screenshot({
    path: info.outputPath('rig-selected-block.png'),
    fullPage: true,
  });
  const initialViewport = page.viewportSize()!;
  await page.setViewportSize({
    width: initialViewport.height,
    height: initialViewport.width,
  });
  const verticalAfterRotation = await page.evaluate(
    () => matchMedia('(max-width: 47.99rem)').matches,
  );
  if (verticalAfterRotation && !phone)
    await rig
      .getByRole('button', { name: /^My amp TONE3000 · Model(?: |$)/ })
      .click();
  const rotatedControl = (
    verticalAfterRotation
      ? page
          .getByRole('dialog')
          .getByRole('group', { name: 'Quick block parameters' })
      : rig.getByRole('region', {
          name: 'Sound controls and the selected block',
        })
  )
    .getByRole('slider', { name: /(?:My amp )?Input gain/ })
    .last();
  await expect(rotatedControl).toBeVisible();
  await rotatedControl.scrollIntoViewIfNeeded();
  await expect(rotatedControl).toBeInViewport();
  if (!verticalAfterRotation) {
    // The C2 workspace: the chain above, the panel with the selected block
    // under it at the same width.
    const chainBounds = (await rig
      .locator('[data-slot=chain-workspace] > div')
      .first()
      .boundingBox())!;
    const inspectorBounds = (await rig
      .getByRole('region', { name: 'Sound controls and the selected block' })
      .boundingBox())!;
    expect(inspectorBounds.y).toBeGreaterThanOrEqual(
      chainBounds.y + chainBounds.height,
    );
    expect(Math.abs(inspectorBounds.width - chainBounds.width)).toBeLessThan(2);
  }
  await page.screenshot({
    path: info.outputPath('rig-selected-landscape.png'),
    fullPage: true,
  });
  await page.setViewportSize(initialViewport);
  await closePhoneEditor();
  // The preset picker is in the top bar on a wide screen and in the rig region on a phone.
  const picker = page.getByRole('button', { name: /^Playing preset/ });
  // A phone's capsule keeps its row for the name: Retry waits in the
  // opened capsule's tray.
  // Right after the rotation the button can still be in the wide layout, so look again.
  const retry = page.getByRole('button', {
    name: 'Retry presets',
    exact: true,
  });
  await expect(async () => {
    await rigButton(page, 'Retry presets');
    await expect(retry).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  const pickerBox = (await picker.boundingBox())!;
  const retryBox = (await retry.boundingBox())!;
  expect(
    retryBox.y + retryBox.height <= pickerBox.y ||
      retryBox.y >= pickerBox.y + pickerBox.height ||
      retryBox.x + retryBox.width <= pickerBox.x ||
      retryBox.x >= pickerBox.x + pickerBox.width,
  ).toBe(true);
  await expect(retry).toBeEnabled();
  // The capsule's picker is compact: name and ‹ › at the capsule's height;
  // a phone also fits Retry presets beside them.
  expect(pickerBox.width).toBeGreaterThan(
    page.viewportSize()!.width < 768 ? 40 : 60,
  );
  await expect(rig.getByRole('group', { name: 'Block position' })).toHaveCount(
    0,
  );
  await (await rigButton(page, 'Preset actions')).click();
  await page
    .getByRole('button', { name: 'Model artwork', exact: true })
    .click();
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  // The C2 chain keeps the choice and draws the model pictures in its tiles.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('oxidal-chain-view')))
    .toBe('artwork');
  await expect(
    rig.getByRole('group', { name: 'Sounding tone blocks' }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath('rig-artwork-mobile.png'),
    fullPage: true,
  });
  await (await rigButton(page, 'Preset actions')).click();
  await page
    .getByRole('button', { name: 'Connected icons', exact: true })
    .click();
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('oxidal-chain-view')))
    .toBe('compact');
  await (await rigButton(page, 'Save copy')).click();
  const saveDialog = page.getByRole('dialog', { name: 'Save copy' });
  await expect(saveDialog.getByLabel('Name for sounding copy')).toHaveValue(
    'Amp only',
  );
  const portrait = page.viewportSize()!;
  await page.setViewportSize({
    width: portrait.height,
    height: portrait.width,
  });
  await expect(saveDialog).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  audio = { ...audio, revision: audio.revision + 1 };
  await expect(
    saveDialog.getByRole('button', { name: 'Save a copy' }),
  ).toBeDisabled();
  await expect(saveDialog.getByRole('status')).toContainText('The rig changed');
  expect(saves).toBe(0);
  await saveDialog.getByRole('button', { name: 'Close dialog' }).click();
  await page.setViewportSize(portrait);
  await (await rigButton(page, 'Save copy')).click();
  await saveDialog.getByLabel('Name for sounding copy').fill('My live sound');
  await saveDialog.getByRole('button', { name: 'Save a copy' }).click();
  await expect(saveDialog).toHaveCount(0);
  await expect(rig.getByTestId('live-saved')).toBeVisible();
  expect(saves).toBe(1);
  // A session that reports controls without its route cannot take new
  // blocks: the map offers no add or split points, so nothing can be added
  // at a position the device did not describe.
  await expect(
    rig.getByRole('button', { name: /^Add or split at position/ }),
  ).toHaveCount(0);
  await expect(rig.getByRole('button', { name: /^Add a block/ })).toHaveCount(
    0,
  );
  expect(saves).toBe(1);
  // A recalled session may not contain the previously selected block.
  audio = {
    ...audio,
    session: 'replacement-session',
    preset_name: 'Output only',
    controls: [audio.controls[0]],
  };
  await expect(page.getByTestId('active-preset')).toHaveText('Output only');
  await expect(rig.locator('[data-slot="chain-block"]')).toHaveCount(0);
  await expect(
    rig.getByRole('button', { name: 'Adjust sounding Output' }),
  ).toBeVisible();
  await expect(selectedControl).toHaveCount(0);
  audio = { ...audio, phase: 'stopped', controls: [] };
  await expect(rig).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Audio stopped', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/delay|reverb/i)).toHaveCount(0);
  // A URL cannot enable development controls on an appliance without the capability.
  const health = await (await request.get('/api/v1/health')).json();
  await page.route('**/api/v1/health', (route) =>
    route.fulfill({ json: { ...health, midi_transport: 'unavailable' } }),
  );
  await page.goto('/?development=simulator');
  await expect(
    page.getByRole('heading', { name: 'Audio stopped', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Example preset', { exact: true })).toHaveCount(
    0,
  );
});

test('native preset upload, durable library, exact download and rejected replacement', async ({
  page,
  context,
  request,
}) => {
  await useClassicNavigation(page);
  const before: unknown = await (await request.get('/api/v1/state')).json();
  await page.goto('/#rig');
  await expect(
    page.getByRole('complementary', { name: 'DSP and system resources' }),
  ).toHaveAttribute('data-connected', 'true');
  await goTo(page, 'Library');
  await selectWorkspaceSection(page, 'Library', 'TONE3000');
  await openImportedTone3000(page);
  const fixtureNames = [
    'authored-current.t3kpreset',
    'authored-legacy.t3kpreset',
  ];
  const fixtureIds = fixtureNames.map((name) =>
    createHash('sha256')
      .update(readFileSync(new URL(name, fixtures)))
      .digest('hex'),
  );
  for (const name of fixtureNames) {
    await page
      .getByLabel('TONE3000 preset file')
      .setInputFiles(fileURLToPath(new URL(name, fixtures)));
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'The original file is kept unchanged.' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /^Import…/ })).toBeEnabled();
  }
  const rowSelector = fixtureIds
    .map((id) => `[data-testid="preset-${id}"]`)
    .join(',');
  const rows = page.locator(rowSelector);
  // Originals and the import form share the TONE3000 section.
  await expectWorkspaceSection(page, 'Library', 'TONE3000');
  await expect(rows).toHaveCount(2);
  // Importing the same file again keeps one copy.
  await selectWorkspaceSection(page, 'Library', 'TONE3000');
  await openImportedTone3000(page);
  await page
    .getByLabel('TONE3000 preset file')
    .setInputFiles(fileURLToPath(new URL(fixtureNames[0]!, fixtures)));
  await expect(page.getByRole('button', { name: /^Import…/ })).toBeEnabled();
  await selectWorkspaceSection(page, 'Library', 'TONE3000');
  await openImportedTone3000(page);
  await expect(rows).toHaveCount(2);
  // Rows mark only the exception (legacy format); the current-format row has no tag.
  const current = page.locator(`[data-testid="preset-${fixtureIds[0]}"]`);
  await page
    .getByRole('searchbox', { name: 'Search presets' })
    .fill('no-matching-rig-unique');
  await expect(rows).toHaveCount(0);
  await expect(
    page.getByText('No TONE3000 presets match these filters.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clear preset search' }).click();
  await expect(rows).toHaveCount(2);
  const downloadEvent = page.waitForEvent('download');
  await current.getByRole('button', { name: /^More for / }).click();
  await page.getByRole('menuitem', { name: 'Download' }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toMatch(/\.t3kpreset$/);
  const path = await download.path();
  expect(path).not.toBeNull();
  expect(readFileSync(path!)).toEqual(
    readFileSync(new URL('authored-current.t3kpreset', fixtures)),
  );
  const second = await context.newPage();
  await second.goto('/');
  await goTo(second, 'Library');
  await selectWorkspaceSection(second, 'Library', 'TONE3000');
  await openImportedTone3000(second);
  await expect(second.locator(rowSelector)).toHaveCount(2);
  await page.reload();
  await goTo(page, 'Library');
  await selectWorkspaceSection(page, 'Library', 'TONE3000');
  await openImportedTone3000(page);
  await expect(rows).toHaveCount(2);
  await selectWorkspaceSection(page, 'Library', 'TONE3000');
  await openImportedTone3000(page);
  await page.getByLabel('TONE3000 preset file').setInputFiles({
    name: 'bad.t3kpreset',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('corrupt'),
  });
  await expect(
    page.getByRole('alert').filter({ hasText: 'Not a TONE3000 preset' }),
  ).toContainText('Not a TONE3000 preset');
  await selectWorkspaceSection(page, 'Library', 'TONE3000');
  await openImportedTone3000(page);
  await expect(rows).toHaveCount(2);
  expect(await (await request.get('/api/v1/state')).json()).toEqual(before);
  await selectWorkspaceSection(page, 'Library', 'Mine');
  await openComposer(page, 'tone3000');
  await expect(
    page.getByText(/Playback and editing are not available/),
  ).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

async function loadNativeDraft(page: Page, editor: Locator, sha: string) {
  const loader = editor.getByTestId('native-preset-loader');
  // Wait for the initial worker snapshot before opening the loader. It
  // controls the details element's key and whether it starts collapsed.
  await expect(loader.locator('[role="combobox"]')).toBeEnabled();
  const expand = async () => {
    const summary = loader.locator('summary');
    await expect(summary).toBeVisible();
    if (!(await loader.evaluate((node) => node.hasAttribute('open'))))
      await summary.click();
  };
  await expand();
  await chooseSelectValue(
    page,
    editor.getByLabel('Preset to load'),
    `original:${sha}`,
  );
  // A prior session's native snapshot can remount the loader closed.
  await expand();
  await editor.getByRole('button', { name: 'Load draft' }).click();
  await expect(editor.getByRole('status')).toHaveText('Native preset ready');
}

test('native editor loads real A2, previews, commits and reopens the saved Oxidal tone', async ({
  page,
  request,
}) => {
  test.skip(
    process.env.OXIDAL_NATIVE_EDITOR !== '1',
    'Explicit native build required; pnpm native:check runs this against the real worker',
  );
  test.setTimeout(180000);
  page.setDefaultTimeout(15000);
  const path = process.env.OXIDAL_NATIVE_TEST_PRESET!;
  const bytes = readFileSync(path);
  const imported = await request.post('/api/v1/presets', {
    data: bytes,
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  expect(imported.ok()).toBeTruthy();
  const preset = await imported.json();
  await useClassicNavigation(page);
  await page.goto('/#rig');
  if (test.info().project.name === 'boox-air3c') {
    await goTo(page, 'Settings');
    await setDisplayMode(page, 'epaper');
  }
  await goTo(page, 'Library');
  await openComposer(page, 'tone3000');
  const editor = page.getByRole('region', { name: 'Native preset editor' });
  await expect(editor).toBeVisible();
  await loadNativeDraft(page, editor, preset.sha256);
  await expect(editor.getByLabel('Preset to load')).not.toBeVisible();
  // Direct tone targets use the same owned adjustment transaction as the full browser.
  const directBass = editor.getByRole('button', {
    name: 'Adjust draft Bass',
    exact: true,
  });
  await expect(directBass).toBeVisible();
  const groups = editor.getByRole('group', { name: 'Draft control groups' });
  await groups.getByRole('button', { name: 'Pitch', exact: true }).click();
  await expect(
    editor.getByRole('button', {
      name: 'Adjust draft Pitch shift amount',
      exact: true,
    }),
  ).toBeVisible();
  await expect(directBass).toHaveCount(0);
  await groups.getByRole('button', { name: 'Stereo', exact: true }).click();
  await expect(
    editor.getByRole('button', {
      name: 'Adjust draft Alignment offset',
      exact: true,
    }),
  ).toBeVisible();
  await groups.getByRole('button', { name: 'Tone', exact: true }).click();

  await directBass.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await editor.getByTestId('native-control-browser').locator('summary').click();
  const before = await page.getByTestId('native-readback').textContent();
  await editor
    .getByRole('button', { name: 'Adjust native value', exact: true })
    .click();
  const touch = page
    .getByRole('dialog')
    .getByRole('slider', { name: 'Adjust native value' });
  const starting = await page
    .getByRole('dialog')
    .getByLabel('Normalized value (0–1)')
    .inputValue();
  await touch.click({ position: { x: 20, y: 20 } });
  await expect(
    page.getByRole('dialog').getByLabel('Normalized value (0–1)'),
  ).toHaveValue(starting);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Increase native value' })
    .click();
  await expect(
    page.getByRole('dialog').getByLabel('Normalized value (0–1)'),
  ).toHaveValue(
    String(Math.min(1, Number((Number(starting) + 0.01).toFixed(12)))),
  );
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Restore starting value' })
    .click();
  await touch.press('End');
  await expect(page.getByTestId('native-readback')).toContainText(
    'normalized 1',
  );
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Restore starting value' })
    .click();
  await expect(page.getByTestId('native-readback')).toHaveText(before!);
  await nativeValue(editor, '0.8');
  await expect(page.getByTestId('native-readback')).not.toHaveText(before!);
  // The server applies this preview, but its reply is lost. Cancel must refresh
  // the revision and restore the baseline rather than replaying the preview.
  let loseReply = true;
  await page.route('**/api/v1/native', async (route) => {
    if (
      loseReply &&
      route.request().method() === 'POST' &&
      route.request().postDataJSON().action.kind === 'preview'
    ) {
      loseReply = false;
      await route.fetch();
      await route.abort('failed');
    } else await route.continue();
  });
  await nativeValue(editor, '0.9');
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await page.unroute('**/api/v1/native');
  await expect(page.getByTestId('native-readback')).toHaveText(before!);
  await editor
    .getByRole('button', { name: 'Adjust native value', exact: true })
    .click();
  await nativeValue(editor, '0.75');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Done', exact: true })
    .click();
  await expect(editor.getByRole('status')).toContainText(
    'Unsaved tone changes',
  );
  const edited = await page.getByTestId('native-readback').textContent();
  await chooseSelectValue(
    page,
    editor.getByLabel('Native control'),
    'osEnabled',
  );
  const stagedBefore = await editor
    .getByTestId('native-readback')
    .textContent();
  await editor
    .getByRole('button', { name: 'Adjust native value', exact: true })
    .click();
  await touch.press('End');
  await expect(
    page.getByRole('dialog').getByLabel('Normalized value (0–1)'),
  ).toHaveValue('1');
  await expect(page.getByTestId('native-readback')).toHaveText(stagedBefore!);

  await expect(page.getByRole('dialog')).toContainText('Applied on Done');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Done', exact: true })
    .click();
  await expect(page.getByTestId('native-readback')).toContainText(
    'normalized 1',
  );
  // Qualified controls come from native descriptors, including controls that
  // were previously absent from the hard-coded authoring list.
  const catalog = await (await request.get('/api/v1/native')).json();
  const writable = catalog.parameters.filter(
    (p: { writable: boolean }) => p.writable,
  );
  expect(writable).toHaveLength(40);
  expect(writable.map((p: { id: string }) => p.id)).toEqual(
    expect.arrayContaining([
      'pitchMix',
      'outputBalance',
      'spreadEnabled',
      'spreadOffset',
      'spreadWobble',
      'spreadWobbleEnabled',
      'spreadCrossover',
      'spreadCrossoverEnabled',
      'spreadDiffuseEnabled',
      'alignEnabled',
      'alignOffset',
      'alignWobble',
      'alignWobbleEnabled',
      'alignCrossover',
      'alignCrossoverEnabled',
      'alignDiffuseEnabled',
      'chainPanLeft',
      'chainPanRight',
      'chainPanLinked',
      'chainInvertLeft',
      'chainInvertRight',
      'pitchEnabled',
      'pitchSemitones',
      'pitchStep',
      'pitchTonality',
      'pitchWindow',
    ]),
  );
  for (const [id, label] of [
    ['toneMid', 'Middle'],
    ['toneTreble', 'Treble'],
    ['gateThreshold', 'Gate threshold'],
    ['alignOffset', 'Alignment offset'],
    ['pitchSemitones', 'Pitch shift amount'],
  ]) {
    await chooseSelectValue(page, editor.getByLabel('Native control'), id!);
    await expect(
      editor.getByRole('button', { name: 'Adjust native value', exact: true }),
    ).toContainText(label!);
    await editor
      .getByRole('button', { name: 'Adjust native value', exact: true })
      .click();
    await nativeValue(editor, '0.25');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Done', exact: true })
      .click();
  }
  await chooseSelectValue(
    page,
    editor.getByLabel('Native control'),
    'gateEnabled',
  );
  await editor
    .getByRole('button', { name: 'Adjust native value', exact: true })
    .click();
  await nativeValue(editor, '0.5');
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }),
  ).toBeDisabled();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  // Select a native block, exercise exact toggles and cancellable mix on every
  // device project, then include the committed block change in the saved copy.
  const blockState = await (await request.get('/api/v1/native')).json();
  const blockMix = blockState.block_controls.find(
    (p: { parameter: string }) => p.parameter === 'mix',
  );
  const blockEnabled = blockState.block_controls.find(
    (p: { parameter: string }) => p.parameter === 'enabled',
  );
  expect(blockMix).toBeTruthy();
  await chooseSelectValue(
    page,
    editor.getByLabel('Native control'),
    blockEnabled.id,
  );
  await editor
    .getByRole('button', { name: 'Adjust native value', exact: true })
    .click();
  await nativeValue(editor, '0.5');
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }),
  ).toBeDisabled();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await chooseSelectValue(
    page,
    editor.getByLabel('Native control'),
    blockMix.id,
  );
  const mixBefore = await page.getByTestId('native-readback').textContent();
  await editor
    .getByRole('button', { name: 'Adjust native value', exact: true })
    .click();
  await touch.press('Home');
  await expect(page.getByTestId('native-readback')).toContainText(
    'normalized 0',
  );
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect(page.getByTestId('native-readback')).toHaveText(mixBefore!);
  await editor
    .getByRole('button', { name: 'Adjust native value', exact: true })
    .click();
  await nativeValue(editor, '0.375');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Done', exact: true })
    .click();
  await expect(page.getByTestId('native-readback')).toContainText(
    'normalized 0.375',
  );
  const blockSize = blockState.block_controls.find(
    (p: { parameter: string }) => p.parameter === 'slimSize',
  );
  expect(blockSize.staged).toBe(true);
  await chooseSelectValue(
    page,
    editor.getByLabel('Native control'),
    blockSize.id,
  );
  const sizeBefore = await page.getByTestId('native-readback').textContent();
  await editor
    .getByRole('button', { name: 'Adjust native value', exact: true })
    .click();
  await touch.press('End');
  await expect(page.getByTestId('native-readback')).toHaveText(sizeBefore!);
  await expect(page.getByRole('dialog')).toContainText('Applied on Done');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect(page.getByTestId('native-readback')).toHaveText(sizeBefore!);
  await editor
    .getByRole('button', { name: 'Adjust native value', exact: true })
    .click();
  await nativeValue(editor, '0.75');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Done', exact: true })
    .click();
  await expect(page.getByTestId('native-readback')).toContainText(
    'normalized 0.75',
  );
  const ownedBeforeSave = (await (await request.get('/api/v1/native')).json())
    .owned;
  const published = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/v1/presets/rigs') &&
      r.request().method() === 'POST',
  );
  await editor
    .getByLabel('Preset name')
    .fill(`Browser Oxidal ${test.info().project.name} ${test.info().retry}`);
  await editor.getByRole('button', { name: 'Save as Oxidal preset' }).click();
  const publication = await published;
  expect(publication.ok()).toBe(true);
  const saved = await publication.json();
  await expect(editor).toHaveCount(0);
  const state = await (await request.get('/api/v1/native')).json();
  expect(state.owned).toEqual(ownedBeforeSave);
  expect(state.loaded).toBe(preset.sha256);
  await openComposer(page, 'tone3000');
  await loadNativeDraft(page, editor, preset.sha256);
  await editor.getByTestId('native-control-browser').locator('summary').click();
  await chooseSelectValue(
    page,
    editor.getByLabel('Native control'),
    'toneBass',
  );
  await expect(page.getByTestId('native-readback')).toHaveText(before!);
  await page.getByRole('button', { name: /Back to Library/ }).click();
  async function openSavedTone() {
    const tune = page.getByRole('button', {
      name: `Edit ${saved.manifest.name} settings`,
      exact: true,
    });
    if (!(await tune.isVisible())) {
      await selectWorkspaceSection(page, 'Library', 'Mine');
      const mine = page.getByRole('region', { name: 'Saved rigs' });
      await mine
        .getByRole('searchbox', { name: 'Search presets' })
        .fill(saved.manifest.name);
      const menu = mine.getByRole('button', {
        name: `More for ${saved.manifest.name}`,
        exact: true,
      });
      const row = mine.getByText(saved.manifest.name, { exact: true }).first();
      await expect(row.or(menu).first()).toBeVisible();
      if (await menu.isVisible()) {
        await menu.click();
        await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
      } else {
        await row.click();
        await page.getByRole('button', { name: 'Edit', exact: true }).click();
      }
    }
    await tune.click();
    await expect(editor.getByRole('status')).toHaveText('Native preset ready');
  }
  await page.reload();
  await goTo(page, 'Library');
  await openSavedTone();
  await expect(page.getByTestId('native-readback')).toHaveText(edited!);
  const restored = await (await request.get('/api/v1/native')).json();
  expect(
    restored.block_controls.find(
      (p: { parameter: string }) => p.parameter === 'slimSize',
    ).value,
  ).toBe(0.75);
  for (const id of ['toneMid', 'toneTreble', 'gateThreshold']) {
    expect(
      restored.parameters.find((p: { id: string }) => p.id === id).normalized,
    ).toBeCloseTo(0.25, 4);
  }
  const restoredMix = restored.block_controls.find(
    (p: { parameter: string }) => p.parameter === 'mix',
  );
  await editor.getByTestId('native-control-browser').locator('summary').click();
  await chooseSelectValue(
    page,
    editor.getByLabel('Native control'),
    restoredMix.id,
  );
  await expect(page.getByTestId('native-readback')).toContainText(
    'normalized 0.375',
  );
  await editor
    .getByRole('button', { name: 'Remove selected block', exact: true })
    .click();
  await expect(editor.getByLabel('Native control')).toHaveText('Bass');
  await expect(editor.getByRole('status')).toContainText(
    'Unsaved tone changes',
  );
  await editor.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.getByRole('status')).toHaveText('Native preset ready');
  await editor.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor.getByRole('status')).toContainText(
    'Unsaved tone changes',
  );
  await editor.getByRole('button', { name: 'Undo', exact: true }).click();
  const afterUndo = await (await request.get('/api/v1/native')).json();
  expect(afterUndo.block_controls).toEqual(restored.block_controls);
  await chooseSelectValue(
    page,
    editor.getByLabel('Native control'),
    'toneBass',
  );
  await editor
    .getByRole('button', { name: 'Adjust native value', exact: true })
    .click();
  await touch.press('Home');
  await expect(page.getByTestId('native-readback')).toContainText(
    'normalized 0',
  );
  await page.keyboard.press('Escape');
  await expect(touch).toBeHidden();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close dialog' })
    .click();
  const draftDialog = page.getByRole('dialog', {
    name: 'Edit without playing',
  });
  if (await draftDialog.isVisible())
    await draftDialog.getByRole('button', { name: 'Close dialog' }).click();
  await goTo(page, 'Rig');
  await expect
    .poll(async () => (await (await request.get('/api/v1/native')).json()).edit)
    .toBeNull();
  await goTo(page, 'Library');
  await openSavedTone();
  await expect(page.getByTestId('native-readback')).toHaveText(edited!);
  const original = await request.get(
    `/api/v1/presets/${preset.sha256}/original`,
  );
  expect(await original.body()).toEqual(bytes);
  const portrait = page.viewportSize()!;
  const viewports = [portrait];
  if (
    ['iphone-xr', 'fold4-cover', 'fold4-open', 'boox-air3c'].includes(
      test.info().project.name,
    )
  )
    viewports.push({ width: portrait.height, height: portrait.width });
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await expect(page.getByTestId('native-readback')).toHaveText(edited!);
    const clipped = await editor
      .locator('.native-parameter-grid button')
      .evaluateAll((buttons) =>
        buttons.flatMap((button) => {
          const outer = button.getBoundingClientRect();
          return Array.from(button.children)
            .filter((child) => {
              const inner = child.getBoundingClientRect();
              return (
                inner.bottom > outer.bottom + 1 || inner.right > outer.right + 1
              );
            })
            .map((child) => child.textContent);
        }),
      );
    expect(
      clipped,
      'Every label and readout must stay inside its touch target',
    ).toEqual([]);
    await page.screenshot({
      path: test.info().outputPath(`native-authoring-${viewport.width}.png`),
      fullPage: true,
    });
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.screenshot({
    path: test.info().outputPath('native-authoring.png'),
    fullPage: true,
  });
});

test('native editor rejects stale ownership and replay then expires abandoned edits', async ({
  request,
}) => {
  test.skip(
    process.env.OXIDAL_NATIVE_EDITOR !== '1',
    'Requires the real native worker',
  );
  test.setTimeout(60000);
  const uploaded = await request.post('/api/v1/presets', {
    data: readFileSync(process.env.OXIDAL_NATIVE_TEST_PRESET!),
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  const preset = await uploaded.json();
  let state = await (await request.get('/api/v1/native')).json();
  const command = (
    action: Record<string, unknown>,
    override: Record<string, unknown> = {},
  ) => ({
    session: state.session,
    expected_revision: state.revision,
    request_id: crypto.randomUUID(),
    action,
    ...override,
  });
  async function apply(action: Record<string, unknown>) {
    const response = await request.post('/api/v1/native', {
      data: command(action),
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    state = await response.json();
  }
  await apply({ kind: 'load', id: preset.sha256, owned: false });
  const before = state.parameters.find(
    (p: { id: string }) => p.id === 'toneBass',
  ).value;
  const token = crypto.randomUUID();
  await apply({ kind: 'begin', owner: 'owner', token, target: 'toneBass' });
  const stale = command(
    { kind: 'preview', owner: 'owner', token, sequence: 1, value: 0.9 },
    { expected_revision: state.revision - 1 },
  );
  expect((await request.post('/api/v1/native', { data: stale })).status()).toBe(
    409,
  );
  expect(
    (
      await request.post('/api/v1/native', {
        data: command({
          kind: 'commit',
          owner: 'intruder',
          token,
          sequence: 1,
          value: 0.9,
        }),
      })
    ).status(),
  ).toBe(409);
  const preview = command({
    kind: 'preview',
    owner: 'owner',
    token,
    sequence: 1,
    value: 0.9,
  });
  let response = await request.post('/api/v1/native', { data: preview });
  expect(response.ok()).toBeTruthy();
  state = await response.json();
  const revision = state.revision;
  response = await request.post('/api/v1/native', { data: preview });
  expect(response.ok()).toBeTruthy();
  expect((await response.json()).revision).toBe(revision);
  expect(
    (
      await request.post('/api/v1/native', {
        data: { ...preview, action: { ...preview.action, value: 0.7 } },
      })
    ).status(),
  ).toBe(409);
  await expect
    .poll(
      async () => {
        state = await (await request.get('/api/v1/native')).json();
        return state.edit;
      },
      { timeout: 35000, intervals: [500, 1000] },
    )
    .toBeNull();
  expect(
    state.parameters.find((p: { id: string }) => p.id === 'toneBass').value,
  ).toBe(before);
  expect(
    (
      await request.post('/api/v1/native', {
        data: command({
          kind: 'commit',
          owner: 'owner',
          token,
          sequence: 2,
          value: 0.7,
        }),
      })
    ).status(),
  ).toBe(409);
});

test('playback lifecycle clears a corrupt boot preference without a worker', async ({
  page,
  request,
}, info) => {
  await useClassicNavigation(page);
  // UI failure fixture; the actual HTTP suite corrupts and clears the on-disk record.
  const baseline = await (await request.get('/api/v1/audio')).json();
  let audio = {
    ...baseline,
    phase: 'unavailable',
    configured: null,
    device_owned: false,
    start_on_boot: false,
    controls: [],
    boot_error: 'Invalid boot audio configuration',
  };
  let cleared = false;
  await page.route('**/api/v1/audio', async (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON().action).toEqual({
        kind: 'set_boot',
        enabled: false,
      });
      cleared = true;
      audio = { ...audio, revision: audio.revision + 1, boot_error: null };
    }
    await route.fulfill({ json: audio });
  });
  const mixed = await (await request.get('/api/v1/rig-audio')).json();
  await page.route('**/api/v1/rig-audio', (route) =>
    route.fulfill({
      json: {
        ...mixed,
        phase: 'unavailable',
        configured: null,
        device_owned: false,
        start_on_boot: false,
      },
    }),
  );
  await page.goto('/#rig');
  if (info.project.name === 'boox-air3c') await setDisplayMode(page, 'epaper');
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Audio');
  const panel = page.getByRole('region', { name: 'Playback controls' });
  const clear = panel.getByRole('button', {
    name: 'Clear invalid startup setup',
    exact: true,
  });
  await expect(clear).toBeEnabled();
  const initial = page.viewportSize()!;
  for (const viewport of [
    initial,
    { width: initial.height, height: initial.width },
  ]) {
    await page.setViewportSize(viewport);
    await clear.scrollIntoViewIfNeeded();
    expect((await clear.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await panel.screenshot({
      path: info.outputPath(`boot-recovery-${viewport.width}.png`),
    });
  }
  await clear.click();
  await expect.poll(() => cleared).toBe(true);
  await expect(
    panel.getByRole('button', {
      name: 'Start automatically on future boots',
      exact: true,
    }),
  ).toHaveCount(0);
  expect(audio.phase).toBe('unavailable');
  expect(audio.device_owned).toBe(false);
});

function blockSheet(page: Page) {
  return page
    .getByRole('dialog')
    .filter({ has: page.getByRole('region', { name: 'Block EQ' }) });
}

async function dismissBlockSheet(page: Page) {
  const sheet = blockSheet(page);
  if (await sheet.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  }
}

test('playback lifecycle keeps native authoring available after stop and restart', async ({
  page,
  request,
}) => {
  test.skip(
    process.env.OXIDAL_AUDIO_QUALIFY_NULL !== '1',
    'Explicit Linux native/null qualification required',
  );
  test.setTimeout(180000);
  await useClassicNavigation(page);
  await qualifyAudioProbe(page);
  const bytes = readFileSync(process.env.OXIDAL_NATIVE_TEST_PRESET!);
  const imported = await request.post('/api/v1/presets', {
    data: bytes,
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  expect(imported.ok()).toBe(true);
  const preset = await imported.json();
  const input = {
    endpoint: 'hw:CARD=Qualification,DEV=0',
    direction: 'capture',
    sample_rate: 48000,
    channels: 2,
    format: 's16',
    period_frames: 128,
    periods: 3,
  };
  const state = await (await request.get('/api/v1/audio')).json();
  const started = await request.post('/api/v1/audio', {
    data: {
      session: state.session,
      expected_revision: state.revision,
      action: {
        kind: 'start',
        settings: {
          stream: {
            input,
            output: { ...input, direction: 'playback' },
            input_map: [0, 1],
            output_map: [0, 1],
          },
          preset_id: preset.sha256,
          owned: false,
        },
      },
    },
  });
  expect(started.ok(), await started.text()).toBe(true);
  try {
    // One tap in Library replaces the sounding preset without audio setup.
    let running = await (await request.get('/api/v1/audio')).json();
    // All browser projects and retries share one device catalog.
    const recallName = `Live recall ${test.info().project.name} ${test.info().retry}`;
    const recallCopy = await request.post('/api/v1/audio', {
      data: {
        session: running.session,
        expected_revision: running.revision,
        action: { kind: 'save_copy', name: recallName },
      },
    });
    expect(recallCopy.ok()).toBe(true);
    running = await recallCopy.json();
    // Saving selects the copy. Return to the source before testing one-tap recall.
    const original = await request.post('/api/v1/audio', {
      data: {
        session: running.session,
        expected_revision: running.revision,
        action: { kind: 'load_preset', preset_id: preset.sha256, owned: false },
      },
    });
    expect(original.ok(), await original.text()).toBe(true);
    page.setDefaultTimeout(12000);
    await page.goto('/#rig');
    await goTo(page, 'Library');
    await page
      .getByRole('button', { name: `Play ${recallName}`, exact: true })
      .click();
    await expect(
      page.getByRole('region', { name: 'Sounding rig' }),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/v1/audio')).json()).configured
            .preset_id,
      )
      .toBe(running.saved_copy);
    await goTo(page, 'Settings');
    await selectSettingsSection(page, 'Audio');
    const startup = page.getByRole('region', { name: 'When Oxidal starts' });
    const pinned = async () =>
      (await (await request.get('/api/v1/audio')).json()).start_on_boot;
    await startup.getByRole('radio', { name: 'A preset', exact: true }).click();
    await expect.poll(pinned).toBe(true);
    await startup
      .getByRole('radio', { name: 'Stay silent', exact: true })
      .click();
    await expect.poll(pinned).toBe(false);
    await goTo(page, 'Rig');
    // Recall directly from Rig without returning to Library or audio settings.
    await page.getByRole('button', { name: /^Playing preset/ }).click();
    await page.getByRole('tab', { name: /TONE3000/ }).click();
    await page.locator(`[data-preset="original:${preset.sha256}"]`).click();
    await expect(
      page.getByRole('region', { name: 'Sounding rig' }),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/v1/audio')).json()).configured
            .preset_id,
      )
      .toBe(preset.sha256);
    const nativeBefore = await (await request.get('/api/v1/native')).json();
    await page.goto('/#rig');
    if (test.info().project.name === 'boox-air3c')
      await setDisplayMode(page, 'epaper');
    const sounding = page.getByRole('region', { name: 'Sounding rig' });
    await expect(sounding).toBeVisible();
    const art = sounding.locator(
      '[data-artwork-density="compact"] [data-artwork-image]',
    );
    for (const width of await art.evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().width),
    ))
      expect(width).toBeLessThanOrEqual(41);
    await expect(
      sounding.getByRole('button', { name: 'Save artwork offline' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('region', { name: 'Signal chain', exact: true }),
    ).toHaveCount(0);
    await expect
      .poll(
        async () => (await (await request.get('/api/v1/audio')).json()).phase,
      )
      .toBe('running');
    const liveControls = await (await request.get('/api/v1/audio')).json();
    const outputControl = liveControls.controls.find(
      (c: { target: string }) => c.target === 'outputLevel',
    );
    await sounding
      .getByRole('button', {
        name: `Adjust sounding ${outputControl.label}`,
      })
      .click();
    await page
      .getByRole('slider', { name: 'Adjust sounding value' })
      .press('ArrowLeft');
    // Hear the change while the floating control is still open, before Done or Save.
    await expect
      .poll(async () => {
        const current = await (await request.get('/api/v1/audio')).json();
        return current.controls.find(
          (p: { target: string }) => p.target === 'outputLevel',
        ).value;
      })
      .not.toBe(outputControl.value);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Cancel', exact: true })
      .click();
    await expect
      .poll(async () => {
        const current = await (await request.get('/api/v1/audio')).json();
        return current.controls.find(
          (p: { target: string }) => p.target === 'outputLevel',
        ).value;
      })
      .toBe(outputControl.value);
    await sounding
      .getByRole('button', {
        name: `Adjust sounding ${outputControl.label}`,
      })
      .click();
    await page
      .getByRole('slider', { name: 'Adjust sounding value' })
      .press('ArrowLeft');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Done', exact: true })
      .click();
    await expect(sounding.getByTestId('live-status')).toHaveText(
      'Unsaved edits',
    );
    const live = await (await request.get('/api/v1/audio')).json();
    expect(live.modified).toBe(true);
    const liveLevel = live.controls.find(
      (p: { target: string }) => p.target === 'outputLevel',
    );
    await expect(sounding.getByTestId('live-readback')).toContainText(
      liveLevel.display,
    );
    // The gesture owns the control until Done or Cancel releases it.
    await sounding
      .getByRole('button', {
        name: `Adjust sounding ${outputControl.label}`,
      })
      .click();
    await page
      .getByRole('slider', { name: 'Adjust sounding value' })
      .press('ArrowLeft');
    await expect
      .poll(async () => {
        const current = await (await request.get('/api/v1/audio')).json();
        return current.controls.find(
          (p: { target: string }) => p.target === 'outputLevel',
        ).value;
      })
      .not.toBe(liveLevel.value);
    const beforeOther = await (await request.get('/api/v1/audio')).json();
    const other = await request.post('/api/v1/audio', {
      data: {
        session: beforeOther.session,
        expected_revision: beforeOther.revision,
        action: { kind: 'set_control', target: 'outputLevel', value: 0.4 },
      },
    });
    expect(other.status()).toBe(409);
    expect(await other.text()).toContain('Finish the active adjustment');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Cancel', exact: true })
      .click();
    await expect
      .poll(async () => {
        const current = await (await request.get('/api/v1/audio')).json();
        return current.controls.find(
          (p: { target: string }) => p.target === 'outputLevel',
        ).value;
      })
      .toBeCloseTo(liveLevel.value, 5);
    const released = await (await request.get('/api/v1/audio')).json();
    const accepted = await request.post('/api/v1/audio', {
      data: {
        session: released.session,
        expected_revision: released.revision,
        action: { kind: 'set_control', target: 'outputLevel', value: 0.4 },
      },
    });
    expect(accepted.ok(), await accepted.text()).toBe(true);
    const confirmed = await accepted.json();
    const level = confirmed.controls.find(
      (c: { target: string }) => c.target === 'outputLevel',
    );
    expect(level.value).toBeCloseTo(0.4, 5);
    await expect(sounding.getByTestId('live-readback')).toContainText(
      level.display,
    );
    await expect(
      sounding.getByRole('button', {
        name: 'Adjust sounding ' + outputControl.label,
      }),
    ).toBeEnabled();
    // Stereo deck is contextual, but edits still reach the sounding worker.
    await sounding.getByRole('button', { name: 'Stereo', exact: true }).click();
    const spread = sounding.getByRole('button', {
      name: /^Adjust sounding Spread (On|Off)$/,
    });
    await expect(spread).toHaveAttribute('aria-pressed', 'false');
    await spread.click();
    await expect(spread).toHaveAttribute('aria-pressed', 'true');
    const crossover = sounding.getByRole('button', {
      name: 'Adjust sounding Crossover frequency',
    });
    await expect(crossover).toContainText('130 Hz');
    await crossover.click();
    await page
      .getByRole('slider', { name: 'Adjust sounding value', exact: true })
      .press('ArrowRight');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(crossover).not.toContainText('130 Hz');
    await test.info().attach('live-stereo-controls', {
      body: await sounding.screenshot(),
      contentType: 'image/png',
    });
    await sounding.getByRole('button', { name: 'Tone', exact: true }).click();
    await expect(spread).toHaveCount(0);
    // Real effect bypass/readback and button geometry, not just the silent preview.
    const blocks = sounding.locator(
      '[data-slot="chain-block"], li[data-node] > button[aria-pressed]',
    );
    const rotate = async (viewport: { width: number; height: number }) => {
      await page.setViewportSize(viewport);
      // Let the media query switch between the inspector and phone sheet.
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
    };
    const firstBlock = liveControls.controls.find(
      (c: { target: string }) =>
        c.target.startsWith('block:') && c.target.endsWith(':enabled'),
    );
    await blocks.first().click();
    const panelPower = page.getByRole('switch', {
      name: /^(Block on|Bypassed)$/,
    });
    const sheetPower = blockSheet(page).locator('[data-slot="toggle"]');
    await expect(panelPower.or(sheetPower)).toBeVisible();
    const compact = await sheetPower.isVisible();
    const power = compact ? sheetPower : panelPower;
    const checked = compact ? 'aria-pressed' : 'aria-checked';
    await power.click();
    await expect
      .poll(async () => {
        const current = await (await request.get('/api/v1/audio')).json();
        return current.controls.find(
          (c: { target: string }) => c.target === firstBlock.target,
        ).value;
      })
      .toBe(firstBlock.value === 1 ? 0 : 1);
    await expect(power).toHaveAttribute(
      checked,
      firstBlock.value === 1 ? 'false' : 'true',
    );
    await power.click();
    await expect(power).toHaveAttribute(
      checked,
      String(firstBlock.value === 1),
    );
    await dismissBlockSheet(page);
    const portrait = page.viewportSize()!;
    for (const viewport of [
      portrait,
      { width: portrait.height, height: portrait.width },
      portrait,
    ]) {
      await rotate(viewport);
      const cards = await blocks.evaluateAll((items) =>
        items.map((item) => ({
          top: item.getBoundingClientRect().top,
          buttonBottom: item.getBoundingClientRect().bottom,
        })),
      );
      for (const card of cards)
        for (const other of cards) {
          if (Math.abs(card.top - other.top) < 1)
            expect(
              Math.abs(card.buttonBottom - other.buttonBottom),
            ).toBeLessThan(1);
        }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    const eq = page.getByRole('region', { name: 'Block EQ' });
    const openBlock = async () => {
      if (!(await eq.isVisible())) await blocks.first().click();
      await expect(eq).toBeVisible();
    };
    await openBlock();
    const eqBefore = (await (await request.get('/api/v1/audio')).json()).eq[0];
    await eq.getByRole('button', { name: /^Adjust EQ Gain / }).click();
    const eqDialog = page.getByRole('dialog', { name: 'EQ · Gain' });
    await eqDialog
      .getByRole('slider', { name: 'Adjust EQ Gain' })
      .press('ArrowRight');
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/v1/audio')).json()).eq[0].eq.bands[1]
            .gainDb,
      )
      .not.toBe(eqBefore.eq.bands[1].gainDb);
    await eqDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/v1/audio')).json()).eq[0].eq,
      )
      .toEqual(eqBefore.eq);
    await eq.getByRole('button', { name: /^Adjust EQ Gain / }).click();
    await eqDialog
      .getByRole('slider', { name: 'Adjust EQ Gain' })
      .press('ArrowRight');
    await eqDialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(eqDialog).toHaveCount(0);
    const eqEdited = (await (await request.get('/api/v1/audio')).json()).eq;
    expect(eqEdited[0].eq.bands[1].gainDb).not.toBe(
      eqBefore.eq.bands[1].gainDb,
    );
    for (const viewport of [
      portrait,
      { width: portrait.height, height: portrait.width },
    ]) {
      await rotate(viewport);
      await openBlock();
      await eq.scrollIntoViewIfNeeded();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await test.info().attach(`live-eq-${viewport.width}x${viewport.height}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    }
    await rotate(portrait);
    // Exercise the real worker with a local provider response.
    let holdDownload = true;
    const fixtures = await routeProviderModels(
      page,
      process.env.OXIDAL_NATIVE_TEST_MODELS!,
      () => (holdDownload ? 1500 : 0),
    );
    const irFixture = fixtures.find(
      (f) => f.metadata.title === 'IR audition fixture',
    )!;
    expect(irFixture).toBeTruthy();
    const beforeModel = await (await request.get('/api/v1/audio')).json();
    await openBlock();
    await page
      .getByRole('button', { name: /^Change(?: .+)?…$/ })
      .first()
      .click();
    const picker = page.getByRole('dialog', { name: 'Choose model' });
    const tryFixture = picker
      .getByRole('tabpanel', { name: 'Trending' })
      .getByRole('button', { name: 'Try Audition fixture', exact: true });
    for (const [name, viewport] of [
      ['portrait', portrait],
      ['landscape', { width: portrait.height, height: portrait.width }],
    ] as const) {
      await rotate(viewport);
      await expect(tryFixture).toBeVisible();
      expect(
        await picker.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await tryFixture.click({ trial: true });
      const model = await tryFixture.boundingBox();
      const coarse = await page.evaluate(
        () => matchMedia('(pointer: coarse)').matches,
      );
      expect(model?.height).toBeGreaterThanOrEqual(coarse ? 44 : 32);
      await page.screenshot({
        path: test.info().outputPath(`model-picker-${name}.png`),
      });
    }
    await rotate(portrait);
    await tryFixture.click();
    await picker
      .getByRole('button', { name: 'Cancel download', exact: true })
      .click();
    await expect(picker).toHaveCount(0);
    await page.waitForTimeout(1600);
    expect((await (await request.get('/api/v1/audio')).json()).models).toEqual(
      beforeModel.models,
    );
    holdDownload = false;
    if (portrait.width < 768) await blocks.first().click();
    await page
      .getByRole('button', { name: /^Change(?: .+)?…$/ })
      .first()
      .click();
    await tryFixture.click();
    await expect(
      picker.getByRole('status').filter({ hasText: /Auditioning/ }),
    ).toBeVisible();
    await picker.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(picker).toHaveCount(0);
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/v1/audio')).json()).model_change
            ?.phase,
      )
      .toBe('applied');
    await expect(blocks.first()).toContainText('Audition fixture');
    const confirmedAfterOther = await (
      await request.get('/api/v1/audio')
    ).json();

    expect((await (await request.get('/api/v1/native')).json()).revision).toBe(
      nativeBefore.revision,
    );
    await expect(
      sounding.getByRole('button', { name: 'Done', exact: true }),
    ).toHaveCount(0);
    const saveNativeCopy = async () => {
      const response = page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/v1/audio') &&
          r.request().method() === 'POST' &&
          r.request().postDataJSON()?.action?.kind === 'save_copy',
        { timeout: 30000 },
      );
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Save a copy', exact: true })
        .click();
      expect((await response).ok()).toBe(true);
    };
    await (await rigButton(page, 'Save copy')).click();
    await page
      .getByRole('dialog')
      .getByLabel('Name for sounding copy')
      .fill(`Live ${test.info().project.name}`);
    await saveNativeCopy();
    await expect(sounding.getByTestId('live-saved')).toContainText(
      'Copy saved in Library',
    );
    const savedLive = await (await request.get('/api/v1/audio')).json();
    expect(savedLive.phase).toBe('running');
    expect(savedLive.controls).toEqual(confirmedAfterOther.controls);
    expect(savedLive.saved_copy).toMatch(/^[0-9a-f]{64}$/);
    expect((await (await request.get('/api/v1/native')).json()).revision).toBe(
      nativeBefore.revision,
    );
    // Capture the instrument from the top; full-page screenshots otherwise retain
    // the sticky rail at the previous scroll offset and obscure the preset header.
    await page.evaluate(() => window.scrollTo(0, 0));
    const headingBox = await page.getByTestId('active-preset').boundingBox();
    const railBox = await page
      .getByRole('complementary', { name: 'DSP and system resources' })
      .boundingBox();
    expect(
      headingBox && railBox && headingBox.y >= railBox.y + railBox.height,
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath('sounding-rig.png'),
      fullPage: true,
    });

    await goTo(page, 'Settings');
    await selectSettingsSection(page, 'Audio');
    const audio = page.getByRole('region', { name: 'Playback controls' });
    const playbackStatus = audio
      .getByRole('status')
      .and(page.locator('[data-phase]'));
    await expect(playbackStatus).toContainText('Running');
    const currentBuffers = audio.getByRole('region', {
      name: 'Adjust current session',
    });
    await currentBuffers
      .getByRole('radiogroup', { name: 'Session buffer', exact: true })
      .getByRole('radio', { name: '256', exact: true })
      .click();
    // Interface routing sits under Device; Apply still sends it.
    await audio.getByText('Interface routing', { exact: true }).click();
    await audio.getByLabel('Session input right channel').fill('1');
    const appliedResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/audio/change') &&
        response.request().method() === 'POST' &&
        response.request().postDataJSON().kind === 'apply',
    );
    await currentBuffers
      .getByRole('button', { name: 'Apply and restart audio', exact: true })
      .click();
    const applied = await appliedResponse;
    expect(applied.ok()).toBe(true);
    const receipt = await applied.json();
    expect(receipt.candidate.input.period_frames).toBe(256);
    expect(receipt.candidate.input_map).toEqual([0, 0]);
    await keepAudioSettings(page);
    const reconfigured = await (await request.get('/api/v1/audio')).json();
    expect(reconfigured.configured.stream.input.period_frames).toBe(256);
    expect(reconfigured.configured.stream.input_map).toEqual([0, 0]);
    expect(reconfigured.configured.preset_id).toBe(
      savedLive.configured.preset_id,
    );
    expect(reconfigured.controls).toEqual(savedLive.controls);
    await expect(playbackStatus).toContainText('Running');
    await expect(
      currentBuffers.getByRole('radio', { name: '256', exact: true }),
    ).toHaveAttribute('aria-checked', 'true');
    await expect(
      currentBuffers.getByRole('button', {
        name: 'Apply and restart audio',
        exact: true,
      }),
    ).toBeDisabled();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: test.info().outputPath('audio-apply.png'),
      fullPage: true,
    });
    await audio
      .getByRole('button', { name: 'Stop audio', exact: true })
      .click();
    await expect(playbackStatus).toHaveText('Stopped');
    await expect(
      page.getByRole('complementary', { name: 'DSP and system resources' }),
    ).toHaveAttribute('data-connected', 'true');
    await goTo(page, 'Library');
    await openComposer(page, 'tone3000');
    const editor = page.getByRole('region', { name: 'Native preset editor' });
    await expect(editor).toBeVisible();
    await loadNativeDraft(page, editor, preset.sha256);
    const offlineSave = page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/v1/presets/rigs') &&
        r.request().method() === 'POST',
    );
    await editor
      .getByLabel('Preset name')
      .fill(`Stopped audio ${test.info().project.name}`);
    await editor.getByRole('button', { name: 'Save as Oxidal preset' }).click();
    expect((await offlineSave).ok()).toBe(true);
    await expect(editor).toHaveCount(0);
    const saved = await (await request.get('/api/v1/native')).json();
    expect(saved.session).toBe(nativeBefore.session);
    expect(saved.owned).toHaveLength(nativeBefore.owned.length + 1);
    expect(saved.owned).toEqual(
      expect.arrayContaining([
        ...nativeBefore.owned,
        expect.objectContaining({
          id: savedLive.saved_copy,
          source_sha256: preset.sha256,
        }),
      ]),
    );
    await goTo(page, 'Rig');
    await expect(
      page.getByRole('heading', { name: 'Audio stopped', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Quick controls', { exact: true })).toHaveCount(
      0,
    );
    await expect(
      page.getByLabel('Example preset', { exact: true }),
    ).toHaveCount(0);
    await goTo(page, 'Settings');
    await audio
      .getByRole('button', { name: 'Resume audio', exact: true })
      .click();
    await expect(playbackStatus).toContainText('Running');
    expect(
      (await (await request.get('/api/v1/audio')).json()).controls,
    ).toEqual(savedLive.controls);
    const restarted = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/audio') &&
        response.request().method() === 'POST' &&
        response.request().postDataJSON()?.action.kind === 'restart',
    );
    await audio
      .getByRole('button', { name: 'Restart audio', exact: true })
      .click();
    const restartResponse = await restarted;
    expect(restartResponse.ok(), await restartResponse.text()).toBe(true);
    expect((await restartResponse.json()).controls).toEqual(savedLive.controls);
    await expect(
      audio.getByRole('button', { name: 'Stop audio', exact: true }),
    ).toBeEnabled();
    await expect(playbackStatus).toContainText('Running');
    await audio
      .getByRole('button', { name: 'Stop audio', exact: true })
      .click();
    await expect(playbackStatus).toHaveText('Stopped');
    expect((await (await request.get('/api/v1/native')).json()).loaded).toBe(
      saved.loaded,
    );
    expect(
      (await (await request.get('/api/v1/audio')).json()).device_owned,
    ).toBe(false);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    // Start from empty through the shared picker, then extend the actual native rig.
    const originalsBeforeNew = await (
      await request.get('/api/v1/presets')
    ).json();
    await goTo(page, 'Library');
    await openComposer(page, 'effects');
    const newRig = page.getByRole('region', { name: 'Effects authoring' });
    await newRig
      .getByLabel('Preset name', { exact: true })
      .fill(`Created ${test.info().project.name}`);
    await newRig
      .getByRole('button', { name: 'Add effect', exact: true })
      .click();
    await page
      .getByRole('dialog', { name: 'Add effect' })
      .getByRole('button', { name: 'NAM model', exact: true })
      .click();
    await tryFixture.click();
    await expect(picker).toHaveCount(0);
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/v1/audio')).json()).model_change
            ?.phase,
      )
      .toBe('applied');
    await expect(blocks).toHaveCount(1);
    await sounding
      .getByRole('button', { name: 'Add a block', exact: true })
      .click();
    await page
      .getByRole('button', { name: /^Amp, pedal or rig capture/ })
      .click();
    await page
      .getByLabel('Available insertion positions')
      .getByRole('button')
      .first()
      .click();
    await tryFixture.click();
    await expect(picker).toHaveCount(0);
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/v1/audio')).json()).models.length,
      )
      .toBe(2);
    await expect(blocks).toHaveCount(2);
    await sounding
      .getByRole('button', { name: 'Add a block', exact: true })
      .click();
    await page.getByRole('button', { name: /^Cabinet or room/ }).click();
    await page
      .getByLabel('Available insertion positions')
      .getByRole('button')
      .first()
      .click();
    const results = picker.getByRole('tabpanel', { name: 'Trending' });
    // Add accepts both kinds. Verify the actual IR applied by the worker.
    await results
      .getByRole('button', { name: 'Try IR audition fixture', exact: true })
      .click();
    await expect(picker).toHaveCount(0);
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/v1/audio')).json()).models.length,
      )
      .toBe(3);
    await expect(blocks).toHaveCount(3);
    const created = await (await request.get('/api/v1/audio')).json();
    expect(created.model_change.assignment.asset).toBe(irFixture.id);
    expect(created.configured.draft).toBe(true);
    expect(created.saved_copy).toBeNull();
    expect(await (await request.get('/api/v1/presets')).json()).toEqual(
      originalsBeforeNew,
    );
    await expect(page.getByTestId('resource-state')).toHaveText(
      'Audio running',
      { timeout: 12000 },
    );
    for (const [orientation, size] of [
      ['portrait', portrait],
      ['landscape', { width: portrait.height, height: portrait.width }],
    ] as const) {
      await rotate(size);
      await expect(
        sounding.getByRole('button', { name: 'Add a block', exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      expect(
        await sounding.locator('.live-value-trigger').evaluateAll((buttons) =>
          buttons.flatMap((button) => {
            const box = button.getBoundingClientRect();
            return Array.from(button.children).flatMap((child) => {
              const value = child.getBoundingClientRect();
              return value.bottom <= box.bottom + 1 &&
                value.right <= box.right + 1
                ? []
                : [
                    {
                      text: child.textContent,
                      style: {
                        display: getComputedStyle(button).display,
                        font: getComputedStyle(child).font,
                        sizing: getComputedStyle(
                          document.documentElement,
                        ).getPropertyValue('-webkit-text-size-adjust'),
                      },
                      box: box.toJSON(),
                      value: value.toJSON(),
                    },
                  ];
            });
          }),
        ),
      ).toEqual([]);
      // Compact blocks retain separate, full-size touch targets after rotation.
      const blockGeometry = await blocks.evaluateAll((cards) =>
        cards.map((card) => ({
          height: card.getBoundingClientRect().height,
          buttons: [card].map((button) => {
            const box = button.getBoundingClientRect();
            return { width: box.width, height: box.height };
          }),
        })),
      );
      for (const card of blockGeometry) {
        // BOOX uses heavier borders and larger theme touch targets.
        expect(card.height).toBeLessThanOrEqual(128);
        for (const button of card.buttons) {
          expect(button.width).toBeGreaterThanOrEqual(44);
          expect(button.height).toBeGreaterThanOrEqual(44);
        }
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: test.info().outputPath(`created-native-${orientation}.png`),
        fullPage: true,
      });
    }
    await rotate(portrait);
    await (await rigButton(page, 'Save copy')).click();
    await page
      .getByRole('dialog')
      .getByLabel('Name for sounding copy')
      .fill(`New NAM ${test.info().project.name}`);
    await saveNativeCopy();
    await expect(sounding.getByTestId('live-saved')).toBeVisible();
    const createdCopy = await (await request.get('/api/v1/audio')).json();
    const nativeCopies = await (await request.get('/api/v1/native')).json();
    expect(
      nativeCopies.owned.find(
        (copy: { id: string }) => copy.id === createdCopy.saved_copy,
      ).source_sha256,
    ).toBeNull();
  } finally {
    const finalState = await (await request.get('/api/v1/audio')).json();
    if (finalState.device_owned) {
      const stopped = await request.post('/api/v1/audio', {
        data: {
          session: finalState.session,
          expected_revision: finalState.revision,
          action: { kind: 'stop' },
        },
      });
      expect.soft(stopped.ok(), await stopped.text()).toBe(true);
    }
  }
});

test('asset artwork stays identifiable offline in portrait and landscape', async ({
  page,
}, testInfo) => {
  await useClassicNavigation(page);
  test.setTimeout(60000);
  // Presentation fixture; Rust HTTP tests cover real cache publication/restart/integrity.
  const id = 'a'.repeat(64);
  const amp = 'b'.repeat(64);
  const cab = 'c'.repeat(64);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  await page.route('**/api/v1/presets', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    await route.fulfill({
      json: {
        presets: [
          {
            sha256: id,
            name: 'Artwork fixture',
            source_id: 'fixture',
            framing: 'legacy',
            size_bytes: 600,
            parameter_count: 0,
            block_count: 3,
            embedded_bytes: 0,
            playback_available: false,
          },
        ],
      },
    });
  });
  await page.route(`**/api/v1/presets/${id}/artwork**`, async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'POST')
      return route.fulfill({
        status: 502,
        json: { error: 'Artwork source is unavailable' },
      });
    if (url.pathname.endsWith(`/${amp}`))
      return route.fulfill({ contentType: 'image/png', body: png });
    if (url.pathname.endsWith(`/${cab}`)) return route.fulfill({ status: 404 });
    return route.fulfill({
      json: [
        {
          block_id: 'amp-a',
          title: 'Shared name',
          gear: 'amp',
          key: amp,
          cached: true,
        },
        {
          block_id: 'cab-b',
          title: 'Shared name',
          gear: 'cab',
          key: cab,
          cached: false,
        },
        {
          block_id: 'space-c',
          title: 'Room IR',
          gear: 'space',
          key: null,
          cached: false,
        },
      ],
    });
  });
  const external: string[] = [];
  page.on('request', (request) => {
    if (!new URL(request.url()).hostname.match(/^(127\.0\.0\.1|localhost)$/))
      external.push(request.url());
  });
  await page.goto('/#rig');
  if (testInfo.project.name === 'boox-air3c') {
    await goTo(page, 'Settings');
    await setDisplayMode(page, 'epaper');
  }
  await goTo(page, 'Library');
  // The fixture is a TONE3000 original, which lives in the TONE3000 section.
  await selectWorkspaceSection(page, 'Library', 'TONE3000');
  await openImportedTone3000(page);
  const image = page.getByRole('img', {
    name: 'Shared name · amp',
    exact: true,
  });
  await expect(image).toHaveCount(0);
  await page
    .getByRole('radiogroup', { name: 'Library view' })
    .getByRole('radio', { name: 'Artwork', exact: true })
    .click();
  await expect(image).toBeVisible();
  // WebKit defers a lazy image until it enters the viewport. The fixture sits
  // below the factory collection on phone profiles, so exercise its real load
  // boundary before checking the decoded dimensions.
  await image.scrollIntoViewIfNeeded();
  await expect
    .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBe(1);
  // The artwork view is a grid of covers; each preset's details list every
  // source, with or without a picture.
  await page
    .getByRole('list', { name: 'TONE3000 presets' })
    .getByRole('button', { name: 'Artwork fixture', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toContainText('Shared name');
  await page.keyboard.press('Escape');
  const viewport = page.viewportSize()!;
  await page.setViewportSize({
    width: viewport.height,
    height: viewport.width,
  });
  await expect(image).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath('artwork-landscape.png'),
    fullPage: true,
  });
  await page.reload();
  await goTo(page, 'Library');
  await expect(image).toBeVisible();
  expect(external).toEqual([]);
});

async function nativeValue(editor: Locator, value: string) {
  const dialog = editor.page().getByRole('dialog');
  const input = dialog.getByLabel('Normalized value (0–1)');
  if (!(await input.isVisible()))
    await dialog.getByText('Enter value', { exact: true }).click();
  await input.fill(value);
}

test('graph authoring creates an installed effect rig and saves live controls', async ({
  page,
  request,
}, testInfo) => {
  test.skip(
    process.env.OXIDAL_GRAPH_QUALIFY_NULL !== '1',
    'Requires the real Linux graph worker and explicit ALSA-null fixture',
  );
  test.setTimeout(90000);
  await qualifyAudioProbe(page);
  page.setDefaultTimeout(20000);
  const endpoint = '/api/v1/graph-audio';
  const catalog = await (
    await request.get('/api/v1/plugins/lv2?sample_rate=48000')
  ).json();
  const amplifier = (
    catalog.plugins as {
      name: string;
      ports: { symbol: string; name?: string; unit?: string }[];
    }[]
  ).find((p) => p.name === 'Simple amplifier');
  expect(amplifier).toBeDefined();
  const gainPort = amplifier!.ports.find((p) => p.symbol === 'gain')!;
  const gainLabel = gainPort.name ?? 'gain';
  const read = async () => (await request.get(endpoint)).json();
  const send = async (action: unknown) => {
    const s = await read();
    const response = await request.post(endpoint, {
      data: { session: s.session, expected_revision: s.revision, action },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  };
  const input = {
    endpoint: 'hw:CARD=Qualification,DEV=0',
    direction: 'capture',
    sample_rate: 48000,
    channels: 2,
    format: 's16',
    period_frames: 128,
    periods: 3,
  };
  await send({ kind: 'stop' });
  const configured = await send({
    kind: 'configure',
    stream: {
      input,
      output: { ...input, direction: 'playback' },
      input_map: [0, 1],
      output_map: [0, 1],
    },
  });
  expect(configured.device_owned).toBe(false);
  await send({
    kind: 'start',
    settings: { ...configured.configured, name: 'Previous session' },
  });
  await send({ kind: 'stop' });
  await useClassicNavigation(page);
  await page.goto('/#rig');
  if (testInfo.project.name === 'boox-air3c')
    await setDisplayMode(page, 'epaper');
  await goTo(page, 'Library');
  await openComposer(page, 'effects');
  const editor = page.getByRole('region', { name: 'Effects authoring' });
  const name = `Practice ${testInfo.project.name}`;
  // Wait for the stopped session to arrive; it must not rename a new draft.
  await expect(
    editor.getByRole('button', { name: 'Add effect', exact: true }),
  ).toBeEnabled();
  await expect(editor.getByLabel('Preset name', { exact: true })).toHaveValue(
    'New preset',
  );
  await editor.getByLabel('Preset name', { exact: true }).fill(name);
  await editor.getByRole('button', { name: 'Add effect', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Add effect' });
  await picker
    .getByLabel('Search effects', { exact: true })
    .fill('Simple amplifier');
  const select = picker.getByRole('button', {
    name: 'Simple amplifier',
    exact: true,
  });
  await expect(select).toBeEnabled();
  const viewport = page.viewportSize()!;
  for (const [orientation, size] of [
    [
      'portrait',
      {
        width: Math.min(viewport.width, viewport.height),
        height: Math.max(viewport.width, viewport.height),
      },
    ],
    [
      'landscape',
      {
        width: Math.max(viewport.width, viewport.height),
        height: Math.min(viewport.width, viewport.height),
      },
    ],
  ] as const) {
    await page.setViewportSize(size);
    await expect(select).toBeInViewport();
    expect(
      await picker.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBeTruthy();
    const box = await select.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({
      path: testInfo.outputPath(`effects-picker-${orientation}.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize(viewport);
  await select.click();
  await editor
    .getByRole('button', { name: 'Audition preset', exact: true })
    .click();
  // Save is on the chain bar, as on every Rig.
  await expect(
    editor.getByRole('button', { name: 'Save', exact: true }),
  ).toBeVisible();
  if (await page.evaluate(() => matchMedia('(min-width: 64rem)').matches))
    await editor.getByRole('button', { name: /^All controls/ }).click();
  const adjust = editor.getByRole('button', {
    name: `Adjust ${gainLabel} value`,
    exact: true,
  });
  await adjust.click();
  const dialog = page.getByRole('dialog', { name: gainLabel, exact: true });
  await dialog.getByText('Enter value', { exact: true }).click();
  await dialog.getByLabel(`Draft ${gainLabel}`, { exact: true }).fill('-35');
  await expect
    .poll(async () => (await read()).native_values[0].value)
    .toBe(-35);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(async () => (await read()).native_values[0].value).toBe(0);
  await adjust.click();
  await dialog.getByText('Enter value', { exact: true }).click();
  await dialog.getByLabel(`Draft ${gainLabel}`, { exact: true }).fill('-35');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect
    .poll(async () => (await read()).native_values[0].value)
    .toBe(-35);
  // Audio settings must operate on the sounding effects owner, not native playback.
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Audio');
  const playback = page.getByRole('region', { name: 'Playback controls' });
  await expect(playback.getByRole('status').first()).toContainText(
    'Effects audio',
  );
  await playback
    .getByRole('button', { name: 'Stop audio', exact: true })
    .click();
  await expect.poll(async () => (await read()).device_owned).toBe(false);
  await expect(playback.getByRole('status').first()).toContainText(
    'Effects audio',
  );
  await playback
    .getByRole('button', { name: 'Resume audio', exact: true })
    .click();
  await expect.poll(async () => (await read()).phase).toBe('running');
  await expect
    .poll(async () => (await read()).native_values[0]?.value)
    .toBe(-35);
  await playback
    .getByRole('radiogroup', { name: 'Session sample rate', exact: true })
    .getByRole('radio', { name: '44.1 kHz', exact: true })
    .click();
  await playback
    .getByRole('radiogroup', { name: 'Session buffer', exact: true })
    .getByRole('radio', { name: '256', exact: true })
    .click();
  const apply = playback.getByRole('button', {
    name: 'Apply and restart audio',
    exact: true,
  });
  await apply.click();
  await keepAudioSettings(page);
  await expect
    .poll(async () => (await read()).configured.stream.input.sample_rate)
    .toBe(44100);
  await expect.poll(async () => (await read()).phase).toBe('running');
  await expect
    .poll(async () => (await read()).native_values[0]?.value)
    .toBe(-35);
  for (const size of [
    viewport,
    { width: viewport.height, height: viewport.width },
  ]) {
    await page.setViewportSize(size);
    await playback.scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const heights = await playback
      .getByRole('button')
      .evaluateAll((buttons) =>
        buttons
          .map((button) => button.getBoundingClientRect().height)
          .filter((height) => height > 0),
      );
    const minimumHeight = (await page.evaluate(
      () => matchMedia('(pointer: coarse)').matches,
    ))
      ? 44
      : 28;
    expect(heights.length).toBeGreaterThan(0);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(minimumHeight);
    // Capture from a stable top-of-page position: full-page screenshots otherwise
    // place the sticky meter strip over content from the prior scrolled viewport.
    await expect(page.getByTestId('resource-state')).toHaveText(
      'Audio running',
      { timeout: 12000 },
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await page.screenshot({
      path: testInfo.outputPath(`effects-settings-${size.width}.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize(viewport);
  await goTo(page, 'Rig');
  await expect(editor).toBeVisible();
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  const saving = page.getByRole('dialog', { name: 'Save preset' });
  await expect(saving.getByLabel('Save as', { exact: true })).toHaveValue(name);
  await saving
    .getByRole('button', { name: 'Save preset', exact: true })
    .click();
  await expect(saving).toHaveCount(0);
  await expect(
    page.getByText('Effects preset · saved', { exact: true }),
  ).toBeVisible();
  const saved = (await read()).saved_copy;
  expect(saved).toMatch(/^[a-f0-9]{64}$/);
  await goTo(page, 'Rig');
  await expect(
    page.getByRole('region', { name: 'Effects authoring' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Audio stopped', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByTestId('resource-state')).toHaveText('Audio running', {
    timeout: 12000,
  });
  const effect = page.getByRole('region', {
    name: 'Simple amplifier',
    exact: true,
  });
  await expect(effect).toBeVisible();
  await expect(effect.locator('output')).toHaveText(
    `-35${gainPort.unit ? ` ${gainPort.unit}` : ''}`,
  );
  await page.screenshot({
    path: testInfo.outputPath('effects-live.png'),
    fullPage: true,
  });
  await stopAudio(page);
  await expect.poll(async () => (await read()).device_owned).toBe(false);
  await page.reload();
  await goTo(page, 'Library');
  await openComposer(page, 'effects');
  await editor.getByRole('button', { name, exact: true }).click();
  await editor
    .getByRole('button', { name: 'Audition preset', exact: true })
    .click();
  await expect
    .poll(async () => (await read()).native_values[0]?.value)
    .toBe(-35);
  // Startup accepts saved versions only. Pin the reopened preset.
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Audio');
  await playback.getByRole('radio', { name: 'A preset', exact: true }).click();
  await expect.poll(async () => (await read()).start_on_boot).toBe(true);
  expect(
    (await (await request.get('/api/v1/audio')).json()).start_on_boot,
  ).toBe(false);
  await playback
    .getByRole('radio', { name: 'Stay silent', exact: true })
    .click();
  await expect.poll(async () => (await read()).start_on_boot).toBe(false);
  await goTo(page, 'Rig');
  await stopAudio(page);
  await expect.poll(async () => (await read()).device_owned).toBe(false);
});

async function closeControlSheet(page: Page) {
  const detail = page.getByRole('dialog').filter({ hasText: 'every control' });
  if (await detail.isVisible()) {
    await detail.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(detail).toBeHidden();
  }
}

test('mixed rig authoring presents confirmed controls and recalls isolated offline saves', async ({
  page,
  request,
}, info) => {
  test.skip(
    process.env.OXIDAL_RIG_QUALIFY_NULL !== '1' ||
      !process.env.OXIDAL_MIXED_TEST_ROOT,
    'Maintained Linux native gate supplies the mixed worker and fixture',
  );
  test.setTimeout(240000);
  page.setDefaultTimeout(20000);
  await useClassicNavigation(page);
  await qualifyAudioProbe(page);
  const root = process.env.OXIDAL_MIXED_TEST_ROOT!;
  const revision = readFileSync(
    join(root, 'mixed-preset-revision'),
    'utf8',
  ).trim();
  const folder = join(root, 'worker-rigs', revision);
  const manifest = JSON.parse(
    readFileSync(join(folder, 'manifest.json'), 'utf8'),
  );
  manifest.name = `Browser rig ${info.project.name} ${info.retry}`;
  const sources: Record<string, unknown> = {};
  for (const resource of manifest.resources) {
    const imported = await request.post('/api/v1/presets', {
      data: readFileSync(join(folder, resource.path)),
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    expect(imported.ok()).toBe(true);
    sources[resource.id] = {
      kind: 'original',
      preset: (await imported.json()).sha256,
    };
  }
  const published = await request.post('/api/v1/presets/rigs', {
    data: { manifest_json: JSON.stringify(manifest), resources: sources },
  });
  expect(published.ok()).toBe(true);
  const document = await published.json();
  const get = async () => (await request.get('/api/v1/rig-audio')).json();
  const command = async (action: unknown) => {
    const s = await get();
    const r = await request.post('/api/v1/rig-audio', {
      data: { session: s.session, expected_revision: s.revision, action },
    });
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  await command({ kind: 'stop' });
  const input = {
    endpoint: 'hw:CARD=Qualification,DEV=0',
    direction: 'capture',
    sample_rate: 48000,
    channels: 2,
    format: 's16',
    period_frames: 128,
    periods: 3,
  };
  await command({
    kind: 'start',
    settings: {
      revision: document.revision,
      stream: {
        input,
        output: { ...input, direction: 'playback' },
        input_map: [0, 1],
        output_map: [0, 1],
      },
      recall: null,
    },
  });
  await expect.poll(async () => (await get()).phase).toBe('running');
  await page.goto('/#rig');
  if (info.project.name === 'boox-air3c') await setDisplayMode(page, 'epaper');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  await expect(rig).toBeVisible();
  await expect(page.getByTestId('active-preset')).toHaveText(manifest.name);
  await expect(page.getByRole('region', { name: 'Rig playback' })).toHaveCount(
    0,
  );
  await rig.locator('[data-node="fx_l"]').getByRole('button').first().click();
  await expect(rig.getByRole('region', { name: 'Block EQ' })).toHaveCount(0);
  const target = { kind: 'lv2', node: 'fx_l', symbol: 'gain' };
  const value = async () =>
    (
      (await get()).control.controls as { target: unknown; value: number }[]
    ).find((c) => JSON.stringify(c.target) === JSON.stringify(target))!.value;
  const initial = await value();
  const allControls = async () => {
    await page.getByRole('button', { name: /^All controls/ }).click();
  };
  await allControls();
  const adjust = page
    .getByRole('group', { name: 'Main controls' })
    .getByRole('slider', { name: /gain/i });
  await adjust.press('ArrowRight');
  await expect.poll(value).toBeGreaterThan(initial);
  // The inline slider rounds to its step. Restore the precise fixture value.
  const currentControl = (await get()).control;
  await command({
    kind: 'control',
    command: {
      session: currentControl.session,
      expected_revision: currentControl.revision,
      target,
      value: initial,
    },
  });
  await expect.poll(value).toBe(initial);
  await expect.poll(async () => (await get()).control.modified).toBe(false);
  await page.reload();
  await rig.locator('[data-node="fx_l"]').getByRole('button').first().click();
  if (!(await adjust.isVisible())) await allControls();
  await adjust.press('ArrowRight');
  await expect.poll(value).toBeGreaterThan(initial);
  const changed = await value();
  await expect.poll(async () => (await get()).control.modified).toBe(true);
  await page
    .getByRole('button', { name: 'Fewer controls' })
    .or(
      page
        .getByRole('dialog')
        .getByRole('button', { name: 'Done', exact: true }),
    )
    .click();
  await rig.locator('[data-node="tone"]').getByRole('button').first().click();
  const nativeEq = page.getByRole('region', { name: 'Block EQ' });
  await expect(nativeEq).toBeVisible();
  await expect(page.locator('[data-slot="native-eq-graph"]')).toHaveCount(1);
  await allControls();
  const openDetail = async () => {
    const open = page.getByRole('button', { name: /^All controls/ });
    const undo = page.getByRole('button', { name: 'Undo change', exact: true });
    await expect(open.or(undo).first()).toBeVisible();
    if (await open.isVisible()) await allControls();
  };
  const layoutBefore = (await get()).control.authoring[0].status.layout;
  const nativeGain = (await get()).control.controls.find(
    (c: { target: { kind: string; node: string; parameter?: string } }) =>
      c.target.kind === 'native' &&
      c.target.node === 'tone' &&
      c.target.parameter?.endsWith(':outputGain'),
  );
  const nativeValue = async () =>
    (
      (await get()).control.controls as { target: unknown; value: number }[]
    ).find(
      (c) => JSON.stringify(c.target) === JSON.stringify(nativeGain.target),
    )!.value;
  const openingNative = await nativeValue();
  await page
    .getByRole('slider', { name: 'Output gain', exact: true })
    .press('ArrowRight');
  await expect.poll(nativeValue).toBeGreaterThan(openingNative);
  await expect
    .poll(async () => (await get()).control.authoring[0].status.gesture)
    .toBeNull();
  await page.getByRole('button', { name: 'Undo change', exact: true }).click();
  await expect.poll(nativeValue).toBe(openingNative);
  await page.getByRole('button', { name: 'Redo change', exact: true }).click();
  await expect.poll(nativeValue).toBeGreaterThan(openingNative);
  await page.getByRole('button', { name: 'Undo change', exact: true }).click();
  await expect.poll(nativeValue).toBe(openingNative);
  await page.getByRole('button', { name: 'Copy block', exact: true }).click();
  await expect
    .poll(async () => (await get()).control.authoring[0].status.can_paste)
    .toBe(true);
  await page.getByRole('button', { name: 'Paste block', exact: true }).click();
  await expect
    .poll(
      async () =>
        (await get()).control.authoring[0].status.layout.left.filter(
          (b: { insert: boolean }) => !b.insert,
        ).length,
    )
    .toBe(
      layoutBefore.left.filter((b: { insert: boolean }) => !b.insert).length +
        1,
    );
  await page.getByRole('button', { name: 'Undo change', exact: true }).click();
  await expect
    .poll(async () => (await get()).control.authoring[0].status.layout)
    .toEqual(layoutBefore);
  await page
    .getByRole('button', { name: 'Duplicate block', exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await get()).control.authoring[0].status.layout.left.filter(
          (block: { insert: boolean }) => !block.insert,
        ).length,
    )
    .toBe(
      layoutBefore.left.filter((block: { insert: boolean }) => !block.insert)
        .length + 1,
    );
  await page.getByRole('button', { name: 'Undo change', exact: true }).click();
  await expect
    .poll(async () => (await get()).control.authoring[0].status.layout)
    .toEqual(layoutBefore);
  await closeControlSheet(page);
  await (await rigButton(page, 'Open tuner')).click();
  await expect(
    page.getByRole('dialog').getByLabel('Detected note'),
  ).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close dialog', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openDetail();
  await page.getByText('Preset settings · routing and engine').click();
  await page
    .getByRole('button', { name: 'Use stereo chains', exact: true })
    .click();
  await expect
    .poll(async () => (await get()).control.authoring[0].status.layout.stereo)
    .toBe(true);
  const monitoringBefore = (await get()).control.authoring[0].status.working;
  await page.getByRole('button', { name: 'Solo left', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Solo left', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Match levels', exact: true }),
  ).toBeDisabled();
  await expect
    .poll(async () => (await get()).control.authoring[0].status.tools.solo)
    .toBe('left');
  expect((await get()).control.authoring[0].status.working).toEqual(
    monitoringBefore,
  );
  await page.getByRole('button', { name: 'Both chains', exact: true }).click();
  await expect
    .poll(async () => (await get()).control.authoring[0].status.tools.solo)
    .toBe('none');
  await page.getByRole('button', { name: 'Match levels', exact: true }).click();
  await expect
    .poll(
      async () => (await get()).control.authoring[0].status.tools.balance.state,
    )
    .toBe('listening');
  await page
    .getByRole('button', { name: 'Cancel measurement', exact: true })
    .click();
  await expect
    .poll(
      async () => (await get()).control.authoring[0].status.tools.balance.state,
    )
    .toBe('idle');
  await page.getByRole('button', { name: 'Undo change', exact: true }).click();
  await expect
    .poll(async () => (await get()).control.authoring[0].status.layout)
    .toEqual(layoutBefore);
  const modelSize = (await get()).control.authoring[0].status.settings.find(
    (setting: { target: string }) => setting.target.endsWith(':slimSize'),
  );
  expect(modelSize).toBeTruthy();
  const sizeApplied = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/rig-audio') &&
      response.request().method() === 'POST' &&
      response.request().postDataJSON()?.action?.kind === 'authoring',
  );
  await page
    .getByRole('button', { name: /^NAM size/ })
    .and(page.locator('[aria-pressed="false"]'))
    .click();
  const sizeReply = await sizeApplied;
  expect(sizeReply.ok(), await sizeReply.text()).toBe(true);
  expect((await sizeReply.json()).phase).toBe('starting');
  await expect.poll(async () => (await get()).phase).toBe('running');
  await expect
    .poll(
      async () =>
        (await get()).control.authoring[0].status.settings.find(
          (setting: { target: string }) => setting.target === modelSize.target,
        ).value,
    )
    .not.toBe(modelSize.value);
  // The engine restarts for a model size change. Wait for the editor to
  // remount before deciding whether the phone sheet needs dismissing.
  await expect(
    page
      .getByRole('button', { name: /^NAM size/ })
      .and(page.locator('[aria-pressed="false"]')),
  ).toBeEnabled();
  await closeControlSheet(page);
  const eq = page.getByRole('region', { name: 'Block EQ' });
  await expect(eq).toBeVisible();
  const eqBefore = (await get()).control.eq;
  await eq.getByRole('button', { name: /^Adjust EQ Gain / }).click();
  await page
    .getByRole('slider', { name: 'Adjust EQ Gain' })
    .press('ArrowRight');
  await expect.poll(async () => (await get()).control.eq).not.toEqual(eqBefore);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect.poll(async () => (await get()).control.eq).toEqual(eqBefore);
  await eq.getByRole('button', { name: /^Adjust EQ Gain / }).click();
  await page
    .getByRole('slider', { name: 'Adjust EQ Gain' })
    .press('ArrowRight');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Done', exact: true })
    .click();
  await expect.poll(async () => (await get()).control.eq).not.toEqual(eqBefore);
  const eqEdited = (await get()).control.eq;
  await openDetail();
  await page.getByRole('button', { name: 'Undo change', exact: true }).click();
  await closeControlSheet(page);
  await expect.poll(async () => (await get()).control.eq).toEqual(eqBefore);
  await openDetail();
  await page.getByRole('button', { name: 'Redo change', exact: true }).click();
  await closeControlSheet(page);
  await expect.poll(async () => (await get()).control.eq).toEqual(eqEdited);
  await eq.getByRole('button', { name: 'Reset EQ', exact: true }).click();
  await expect
    .poll(async () => (await get()).control.eq[0].blocks[0].eq.bands[1].gainDb)
    .toBe(0);
  await openDetail();
  await page.getByRole('button', { name: 'Undo change', exact: true }).click();
  await closeControlSheet(page);
  await expect.poll(async () => (await get()).control.eq).toEqual(eqEdited);
  // Only provider transport is mocked; verified assets, actual live worker,
  // immediate readback, settings recovery and independent export remain real.
  const modelFixtures = await routeProviderModels(
    page,
    process.env.OXIDAL_NATIVE_TEST_MODELS!,
  );
  const change = page.getByRole('button', { name: /^Change .+…$/ });
  await expect(change).toBeEnabled();
  const beforeModel = await get();
  await change.click();
  let picker = page.getByRole('dialog', { name: 'Choose model' });
  await picker
    .getByRole('tabpanel', { name: 'Trending' })
    .getByRole('button', {
      name:
        'Try ' +
        modelFixtures.find((f) => f.metadata.format === 'nam')!.metadata.title,
      exact: true,
    })
    .click();
  await expect(
    picker.getByRole('status').filter({ hasText: /Auditioning/ }),
  ).toBeVisible();
  await picker.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect
    .poll(async () => (await get()).control.model_change?.progress.phase)
    .toBe('applied');
  expect((await get()).control.session).toBe(beforeModel.control.session);
  expect((await get()).processed_frames).toBeGreaterThan(
    beforeModel.processed_frames,
  );
  const replacement = (await get()).control.models;
  expect(replacement[0].assignments).toHaveLength(1);
  await openDetail();
  await page.getByRole('button', { name: 'Add block' }).click();
  await page
    .getByRole('button', { name: /^Amp, pedal or rig capture/ })
    .click();
  await page
    .getByRole('dialog', { name: 'Add NAM · position' })
    .getByRole('button', { name: /Left chain · position/ })
    .first()
    .click();
  picker = page.getByRole('dialog', { name: 'Choose model' });
  await picker
    .getByRole('tabpanel', { name: 'Trending' })
    .getByRole('button', {
      name:
        'Try ' +
        modelFixtures.find((f) => f.metadata.format === 'nam')!.metadata.title,
      exact: true,
    })
    .click();
  await expect(picker).toHaveCount(0);
  await expect
    .poll(async () => (await get()).control.model_change?.progress.phase)
    .toBe('applied');
  expect((await get()).control.models[0].assignments).toHaveLength(2);
  await openDetail();
  await page.getByRole('button', { name: 'Add block' }).click();
  await page.getByRole('button', { name: /^Cabinet or room/ }).click();
  await page
    .getByRole('dialog', { name: 'Add IR · position' })
    .getByRole('button', { name: /Left chain · position/ })
    .first()
    .click();
  picker = page.getByRole('dialog', { name: 'Choose model' });
  await picker
    .getByRole('tabpanel', { name: 'Trending' })
    .getByRole('button', {
      name: 'Try IR audition fixture',
      exact: true,
    })
    .click();
  await expect(picker).toHaveCount(0);
  await expect
    .poll(async () => (await get()).control.model_change?.progress.phase)
    .toBe('applied');
  await expect(page.getByRole('button', { name: 'Add block' })).toBeEnabled();
  await closeControlSheet(page);
  const modelSaved = (await get()).control.models;
  expect(modelSaved[0].assignments).toHaveLength(3);
  await expect.poll(value).toBe(changed);
  for (const viewport of [
    page.viewportSize()!,
    { width: page.viewportSize()!.height, height: page.viewportSize()!.width },
  ]) {
    await page.setViewportSize(viewport);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await info.attach(`mixed-live-models-${viewport.width}`, {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  }
  await page.setViewportSize(info.project.use.viewport!);
  const eqSaved = (await get()).control.eq;
  expect(
    await eq.evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await test.info().attach('mixed-eq-controls', {
    body: await eq.screenshot(),
    contentType: 'image/png',
  });
  // Settings must follow this sounding owner, preserving edits before named Save.
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Audio');
  const audioSettings = page.getByRole('region', { name: 'Playback controls' });
  await expect(
    audioSettings.getByRole('button', { name: 'Restart audio', exact: true }),
  ).toBeVisible();
  const buffers = audioSettings.getByRole('region', {
    name: 'Adjust current session',
  });
  const bufferChoices = buffers.getByRole('radiogroup', {
    name: 'Session buffer',
    exact: true,
  });
  await expect(bufferChoices.getByRole('radio', { name: /^129/ })).toHaveCount(
    0,
  );
  await expect(
    buffers.getByRole('button', {
      name: 'Apply and restart audio',
      exact: true,
    }),
  ).toBeDisabled();
  await bufferChoices.getByRole('radio', { name: '256', exact: true }).click();
  await buffers
    .getByRole('radiogroup', { name: 'Session sample rate' })
    .getByRole('radio', { name: '44.1 kHz', exact: true })
    .click();
  await buffers
    .getByRole('button', { name: 'Apply and restart audio', exact: true })
    .click();
  await keepAudioSettings(page);
  await expect
    .poll(async () => (await get()).configured.stream.input.period_frames)
    .toBe(256);
  await expect.poll(async () => (await get()).phase).toBe('running');
  await expect.poll(value).toBe(changed);
  await expect
    .poll(async () => (await get()).control.models)
    .toEqual(modelSaved);
  expect((await get()).configured.stream.input.sample_rate).toBe(44100);
  await expect(audioSettings.locator('.playback-state')).toContainText(
    'Running',
  );
  await expect.poll(value).toBe(changed);

  const settingsViewport = page.viewportSize()!;
  for (const viewport of [
    settingsViewport,
    { width: settingsViewport.height, height: settingsViewport.width },
  ]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`mixed-audio-settings-${viewport.width}.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize(settingsViewport);
  // A slow document response must not overwrite a name entered after Settings.
  let releaseDocument = () => {};
  const pendingDocument = new Promise<void>((resolve) => {
    releaseDocument = resolve;
  });
  const documentUrl = `**/api/v1/presets/rigs/${document.revision}`;
  await page.route(documentUrl, async (route) => {
    await pendingDocument;
    await route.continue();
  });
  await goTo(page, 'Rig');
  const more = await rigButton(page, 'More preset actions');
  await expect(more).toBeDisabled();
  releaseDocument();
  await more.click();
  await page
    .getByRole('dialog', { name: 'Preset actions' })
    .getByRole('button', { name: /^Save a copy/ })
    .click();
  const saveDialog = page.getByRole('dialog', { name: 'Save copy' });
  const nameInput = saveDialog.getByLabel('Preset name', { exact: true });
  const name = `Offline mixed ${info.project.name} ${info.retry}`;
  await nameInput.fill(name);
  await page.unroute(documentUrl);
  const savedRevision = await saveMixedRig(page, request, saveDialog);
  expect(savedRevision).toMatch(/^[a-f0-9]{64}$/);
  await expect(saveDialog).toHaveCount(0);
  await expect.poll(async () => (await get()).phase).toBe('running');
  await stopAudio(page);
  await expect.poll(async () => (await get()).phase).toBe('stopped');
  // The qualification daemon is shared across browser projects.
  expect(
    (
      await request.post('/api/v1/presets/keep-ready', {
        data: { revisions: [] },
      })
    ).ok(),
  ).toBe(true);
  await goTo(page, 'Library');
  const savedLibrary = page.getByRole('region', {
    name: 'Saved rigs',
    exact: true,
  });
  await savedLibrary.getByRole('button', { name: /^Select for bank/ }).click();
  for (const preset of [manifest.name, name]) {
    const ready = savedLibrary.getByRole('checkbox', {
      name: `Include ${preset} in Gapless Bank`,
      exact: true,
    });
    await findSavedRig(savedLibrary, ready);
    // The checkbox reflects membership only after the device confirms the save.
    await expect(ready).not.toBeChecked();
    await ready.click();
    await expect(ready).toBeChecked();
    await expect(ready).toBeEnabled();
  }
  await playSavedRig(page, name);
  await expect(rig).toBeVisible();
  await expect.poll(async () => (await get()).phase).toBe('running');
  await expect.poll(async () => (await get()).control.eq).toEqual(eqSaved);
  await expect.poll(value).toBe(changed);
  await expect.poll(async () => (await get()).control.modified).toBe(false);
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Audio');
  await audioSettings
    .getByRole('radio', { name: 'A preset', exact: true })
    .click();
  await expect.poll(async () => (await get()).start_on_boot).toBe(true);
  expect(
    (await (await request.get('/api/v1/audio')).json()).start_on_boot,
  ).toBe(false);
  await audioSettings
    .getByRole('radio', { name: 'Stay silent', exact: true })
    .click();
  await expect.poll(async () => (await get()).start_on_boot).toBe(false);
  await expect.poll(value).toBe(changed);
  await goTo(page, 'Rig');
  const resident = await get();
  expect(
    (await (await request.get('/api/v1/presets/keep-ready')).json()).revisions,
  ).toEqual(
    expect.arrayContaining([document.revision, resident.configured.revision]),
  );
  expect(
    resident.control.prepared.some(
      (p: { revision: string }) => p.revision === document.revision,
    ),
  ).toBe(true);
  // Switch to a prepared alternative and back without leaving Perform or
  // opening a new stream. Library recall below covers the separate picker path.
  await page.getByRole('button', { name: 'Perform view', exact: true }).click();
  const liveBank = page.getByRole('region', {
    name: 'Gapless Bank',
    exact: true,
  });
  const bankRecall = async (label: string, target: string) => {
    const pad = liveBank.getByRole('button').filter({ hasText: label });
    await expect(pad).toBeEnabled();
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/v1/presets/keep-ready/recall') &&
          r.request().method() === 'POST',
      ),
      pad.click(),
    ]);
    expect(response.ok(), await response.text()).toBe(true);
    await expect(pad).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(async () => (await get()).configured.revision)
      .toBe(target);
    expect((await get()).session).toEqual(resident.session);
  };
  await bankRecall(manifest.name, document.revision);
  await bankRecall(name, resident.configured.revision);
  await page
    .getByRole('button', { name: 'Edit, back to Rig', exact: true })
    .click();
  await expect.poll(value).toBe(changed);

  await goTo(page, 'Library');
  await playSavedRig(page, manifest.name);
  await expect
    .poll(async () => (await get()).configured.revision)
    .toBe(document.revision);
  await expect.poll(async () => (await get()).phase).toBe('running');
  expect((await get()).processed_frames).toBeGreaterThan(
    resident.processed_frames,
  );
  await goTo(page, 'Library');
  await playSavedRig(page, name);
  await expect
    .poll(async () => (await get()).configured.revision)
    .toBe(resident.configured.revision);
  await expect.poll(async () => (await get()).control.eq).toEqual(eqSaved);
  await expect.poll(value).toBe(changed);
  const preparedControls = page.getByTestId('active-preset');
  await expect(preparedControls).toHaveText(name);
  await info.attach('prepared-preset-controls', {
    body: await preparedControls.screenshot(),
    contentType: 'image/png',
  });
  await page.reload();
  await expect(page.getByTestId('active-preset')).toHaveText(name);
  await rig.locator('[data-node="fx_l"]').getByRole('button').first().click();
  for (const mode of info.project.name === 'boox-air3c'
    ? (['epaper'] as const)
    : (['stage'] as const)) {
    await setDisplayMode(page, mode);
    const portrait = page.viewportSize()!;
    for (const viewport of [
      portrait,
      { width: portrait.height, height: portrait.width },
    ]) {
      await page.setViewportSize(viewport);
      await expect(
        page.getByRole('slider', { name: /^amp Amps gain/ }),
      ).toBeVisible();
      // The current chain has one selectable tile per node plus gap controls.
      const tiles = rig.locator('[data-node] [data-slot="chain-block"]');
      await expect(tiles.first()).toBeVisible();
      // Fit scales the whole overview. Check touch targets at reading size,
      // then restore the fitted view for the accessibility audit.
      const canvas = rig
        .locator('[data-slot="pan-zoom"]')
        .filter({ has: page.locator('[data-node]') })
        .first();
      // Rotation can leave the old zoom surface in the DOM until the tree
      // switches between its vertical list and horizontal canvas.
      if (process.env.OXIDAL_E2E_CHAIN_VIEW !== 'map') {
        await expect(rig.locator('.route-canvas')).toHaveAttribute(
          'data-orientation',
          viewport.width < 768 ? 'vertical' : 'horizontal',
        );
      }
      if (await canvas.isVisible()) {
        for (let step = 0; step < 10; step++) {
          const scale = await tiles
            .first()
            .evaluate(
              (el) =>
                el.getBoundingClientRect().width /
                (el as HTMLElement).offsetWidth,
            );
          if (scale >= 0.99) break;
          await canvas.press('=');
          await expect
            .poll(() =>
              tiles
                .first()
                .evaluate(
                  (el) =>
                    el.getBoundingClientRect().width /
                    (el as HTMLElement).offsetWidth,
                ),
            )
            .toBeGreaterThan(scale);
        }
      }
      // Rotation and fit can still be settling on WebKit after the first paint.
      const cramped = () =>
        tiles.evaluateAll((buttons) => {
          const boxes = buttons.map((b) => b.getBoundingClientRect());
          return (
            !boxes.length ||
            boxes.some(
              (b, i) =>
                b.height < 43.5 ||
                b.width < 43.5 ||
                boxes
                  .slice(i + 1)
                  .some(
                    (other) =>
                      Math.max(
                        other.left - b.right,
                        b.left - other.right,
                        other.top - b.bottom,
                        b.top - other.bottom,
                      ) < 7.5,
                  ),
            )
          );
        });
      await expect.poll(cramped).toBe(false);
      if (await canvas.isVisible()) await canvas.press('0');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const audit = await new AxeBuilder({ page })
        .include('[aria-label="Sounding mixed rig"]')
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();
      expect(audit.violations).toEqual([]);
      await page.screenshot({
        path: info.outputPath(`mixed-${viewport.width}.png`),
        fullPage: true,
      });
    }
  }
  // Real checkpoint failures are covered by rig_playback.rs. Inject only the
  // warning text here to qualify its layout and usable controls on each device.
  const warning =
    'Mixed session recovery could not be saved: /var/lib/oxidal/presets/last-rig-session.tmp is unavailable. Current session remains in memory.';
  await page.route('**/api/v1/rig-audio', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const state = await response.json();
    await route.fulfill({
      response,
      json: { ...state, recovery_error: warning },
    });
  });
  const notice = rig
    .locator('details')
    .filter({ hasText: 'Session recovery unavailable' });
  await expect(notice.getByRole('alert')).toHaveText(
    'Session recovery unavailable',
  );
  await expect(notice.getByText(warning, { exact: true })).not.toBeVisible();
  await (await rigButton(page, 'More preset actions')).click();
  await expect(
    page.getByRole('button', { name: 'Stop audio', exact: true }),
  ).toBeEnabled();
  await page.keyboard.press('Escape');
  const toggleRecovery = async () => {
    const summary = notice.locator('summary');
    await summary.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await summary.click({ position: { x: 12, y: 22 } });
  };
  const recoveryViewport = page.viewportSize()!;
  for (const viewport of [
    recoveryViewport,
    { width: recoveryViewport.height, height: recoveryViewport.width },
  ]) {
    await page.setViewportSize(viewport);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await toggleRecovery();
    await expect(notice.getByText(warning, { exact: true })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await toggleRecovery();
    await page.screenshot({
      path: info.outputPath(`mixed-recovery-warning-${viewport.width}.png`),
      fullPage: true,
    });
  }
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Audio');
  await expect(
    page
      .getByRole('region', { name: 'Playback controls' })
      .getByRole('alert')
      .filter({ hasText: 'Session recovery unavailable' }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.unroute('**/api/v1/rig-audio');
  // Library management does not rewrite a portable rig or touch the sounding owner.
  const playingBefore = await get();
  const managedRevision = playingBefore.configured.revision;
  const originalDocument = await (
    await request.get(`/api/v1/presets/rigs/${managedRevision}`)
  ).json();
  await goTo(page, 'Library');
  await selectWorkspaceSection(page, 'Library', 'Set list');

  await page
    .getByRole('button', { name: 'More set list actions', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Manage presets' }).click();
  const row = page.locator(
    `[data-library-kind="rig"][data-library-entry="${managedRevision}"]`,
  );
  const label = `Managed ${info.project.name} ${info.retry}`;
  await row.getByRole('button', { name: /^Preset options:/ }).click();
  const naming = page.getByRole('dialog', {
    name: 'Preset options',
    exact: true,
  });
  await naming
    .getByRole('textbox', { name: 'Name on this device' })
    .fill(label);
  await naming.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(
    row.getByRole('heading', { name: label, exact: true }),
  ).toBeVisible();
  await expect(
    row.getByRole('button', { name: `Move ${label} up`, exact: true }),
  ).toBeEnabled();
  await row
    .getByRole('button', { name: `Move ${label} up`, exact: true })
    .click();
  await expect(
    row.getByRole('button', { name: `Remove ${label}`, exact: true }),
  ).toBeEnabled();
  await row
    .getByRole('button', { name: `Remove ${label}`, exact: true })
    .click();
  await expect(row).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: `Play ${label}`, exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to the set list' }).click();
  await page.getByRole('button', { name: 'More set list actions' }).click();
  await page.getByRole('menuitem', { name: 'Show removed' }).click();
  await row
    .getByRole('button', { name: `Restore ${label}`, exact: true })
    .click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to the set list' }).click();
  await page.getByRole('button', { name: 'More set list actions' }).click();
  await page.getByRole('menuitem', { name: 'Manage presets' }).click();
  await expect(
    row.getByRole('heading', { name: label, exact: true }),
  ).toBeVisible();
  const playingAfter = await get();
  expect(playingAfter.phase).toBe('running');
  expect(playingAfter.control.revision).toBe(playingBefore.control.revision);
  expect(playingAfter.configured).toEqual(playingBefore.configured);
  expect(
    await (await request.get(`/api/v1/presets/rigs/${managedRevision}`)).json(),
  ).toEqual(originalDocument);

  await command({ kind: 'stop' });
});

for (const layout of ['serial', 'scenes'] as const) {
  test(`mixed rig authoring composes ${layout} with native and LV2 effects and offline recall`, async ({
    page,
    request,
  }, info) => {
    test.skip(
      process.env.OXIDAL_RIG_QUALIFY_NULL !== '1' ||
        process.env.OXIDAL_GRAPH_QUALIFY_NULL !== '1' ||
        !process.env.OXIDAL_MIXED_TEST_ROOT,
      'Maintained Linux native gate provides real mixed and graph workers',
    );
    test.setTimeout(120000);
    page.setDefaultTimeout(20000);
    const state = async (path = 'rig-audio') =>
      (await request.get(`/api/v1/${path}`)).json();
    const command = async (path: string, action: unknown) => {
      const s = await state(path);
      const response = await request.post(`/api/v1/${path}`, {
        data: { session: s.session, expected_revision: s.revision, action },
      });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    await command('rig-audio', { kind: 'stop' });
    await command('graph-audio', { kind: 'stop' });
    const input = {
      endpoint: 'hw:CARD=Qualification,DEV=0',
      direction: 'capture',
      sample_rate: 48000,
      channels: 2,
      format: 's16',
      period_frames: 128,
      periods: 3,
    };
    await command('graph-audio', {
      kind: 'configure',
      stream: {
        input,
        output: { ...input, direction: 'playback' },
        input_map: [0, 1],
        output_map: [0, 1],
      },
    });
    const imported = await request.post('/api/v1/presets', {
      data: readFileSync(
        join(process.env.OXIDAL_MIXED_TEST_ROOT!, 'a2-preset.t3kpreset'),
      ),
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    expect(imported.ok()).toBe(true);
    const tone = await imported.json();
    await useClassicNavigation(page);
    await page.goto('/#rig');
    if (info.project.name === 'boox-air3c')
      await setDisplayMode(page, 'epaper');
    await goTo(page, 'Library');
    await openComposer(page, 'effects');
    await page
      .getByRole('button', { name: 'Add saved tone', exact: true })
      .click();
    let dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: tone.name, exact: true }).click();
    const composer = page.getByRole('region', { name: 'Compose rig' });
    if (layout === 'scenes') {
      await composer
        .getByRole('radio', { name: 'Scenes', exact: true })
        .click();
      await expect(
        composer.getByLabel('Scene tails', { exact: true }),
      ).toHaveText('Keep ringing');
      await composer.getByLabel('Scene 1 name', { exact: true }).fill('Clean');
      await composer
        .getByRole('button', { name: 'Add saved tone', exact: true })
        .click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: tone.name, exact: true })
        .click();
      await composer.getByLabel('Scene 2 name', { exact: true }).fill('Lead');
    }
    const name = `Composed ${layout} ${info.project.name} ${info.retry}`;
    await composer.getByLabel('Preset name', { exact: true }).fill(name);
    await composer
      .getByRole('button', { name: 'Add effect', exact: true })
      .click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Search', { exact: true }).fill('Simple amplifier');
    await dialog
      .getByRole('button', { name: 'Simple amplifier', exact: true })
      .click();
    await composer.getByLabel('Mono input').click();
    await page.getByRole('option', { name: 'Right', exact: true }).click();
    if (layout === 'serial') {
      await composer
        .getByRole('button', { name: 'Move Simple amplifier earlier' })
        .click();
      await expect(
        composer.locator('[data-slot="chain-block"]').first(),
      ).toContainText('Simple amplifier');
      await composer
        .getByRole('button', { name: 'Move Simple amplifier later' })
        .click();
    } else {
      await expect(
        composer.getByRole('button', { name: 'Move Simple amplifier earlier' }),
      ).toBeDisabled();
    }
    const initialViewport = page.viewportSize()!;
    for (const viewport of [
      initialViewport,
      { width: initialViewport.height, height: initialViewport.width },
    ]) {
      await page.setViewportSize(viewport);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(`composer-${viewport.width}.png`),
        fullPage: true,
      });
    }
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await composer
      .getByRole('button', { name: 'Play draft', exact: true })
      .click();
    await expect.poll(async () => (await state()).phase).toBe('running');
    const running = await state();
    const document = await (
      await request.get(`/api/v1/presets/rigs/${running.configured.revision}`)
    ).json();
    expect(document.manifest.tone3000.instances).toHaveLength(
      layout === 'scenes' ? 2 : 1,
    );
    expect(document.manifest.oxidal.lv2).toHaveLength(1);
    expect(
      document.manifest.oxidal.graph.nodes.find(
        (n: { kind: string }) => n.kind === 'merge',
      ).inputGains,
    ).toEqual([0, 1]);
    expect(
      (await savedRigs(request)).some((p) => p.revision === document.revision),
    ).toBe(false);
    const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
    // Branch on/off lives in the selected block detail: select the branch tile first.
    const branchToggle = async (name: string) => {
      const id = (await state()).control.branches.find(
        (b: { name: string }) => b.name === name,
      ).id;
      await rig.locator(`[data-node="${id}"] button`).first().click();
      return page.getByRole('switch', {
        name: `${name} on`,
        exact: true,
      });
    };
    await expect(
      rig.getByRole('heading', {
        name: `${layout === 'scenes' ? 'Clean' : tone.name}`,
        exact: true,
      }),
    ).toBeVisible();
    if (layout === 'scenes') {
      const scenes = rig.getByRole('group', { name: 'Scenes' });
      await expect(
        scenes.getByRole('button', { name: /^Scene \d+: Clean$/ }),
      ).toHaveAttribute('aria-pressed', 'true');
      await scenes.getByRole('button', { name: /^Scene \d+: Lead$/ }).click();
      await expect.poll(async () => (await state()).control.scene).toBeTruthy();
      await expect(
        scenes.getByRole('button', { name: /^Scene \d+: Lead$/ }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect
        .poll(async () => (await state()).control.scene_transitioning)
        .toBe(false);
      await expect(await branchToggle('Clean')).toHaveAttribute(
        'aria-checked',
        'false',
      );
      await (await branchToggle('Clean')).click();
      await expect
        .poll(async () =>
          (await state()).control.branches.every(
            (b: { enabled: boolean }) => b.enabled,
          ),
        )
        .toBe(true);
      await expect.poll(async () => (await state()).control.scene).toBeNull();
      await page.route('**/api/v1/midi/devices', (route) =>
        route.fulfill({
          json: {
            available: true,
            inputs: [
              { id: 'hw:Unavailable,0,0', name: 'Unavailable test controller' },
            ],
            warnings: [],
          },
        }),
      );
      const midi = page.getByRole('dialog', { name: 'MIDI assignments' });
      const openMidi = async () => {
        await (await rigButton(page, 'More preset actions')).click();
        await page.getByRole('button', { name: /^MIDI assignments/ }).click();
        await expect(midi).toBeVisible();
      };
      await openMidi();
      await midi.getByLabel('MIDI input', { exact: true }).click();
      await page
        .getByRole('option', {
          name: 'Unavailable test controller',
          exact: true,
        })
        .click();
      await expandMappings(midi);
      await midi.getByLabel('MIDI channel', { exact: true }).click();
      await page.getByRole('option', { name: '2', exact: true }).click();
      await midi.getByLabel('MIDI trigger 2', { exact: true }).click();
      await page.getByRole('option', { name: 'CC press', exact: true }).click();
      await midi.getByLabel('MIDI number 2', { exact: true }).fill('20');
      await midi
        .getByRole('button', { name: 'Map path Clean', exact: true })
        .click();
      await midi.getByLabel('Path Clean CC', { exact: true }).fill('64');
      await midi.getByLabel('Path Clean behavior', { exact: true }).click();
      await page
        .getByRole('option', { name: 'CC on/off', exact: true })
        .click();

      await midi
        .getByRole('button', { name: 'Add parameter mapping', exact: true })
        .click();
      const mappedControl = (await state()).control.controls.find(
        (c: { target: { kind: string; node: string } }) =>
          c.target.kind === 'bypass',
      );
      await midi.getByLabel('MIDI parameter 1', { exact: true }).click();
      await page
        .getByRole('option', {
          name: `${mappedControl.target.node} · ${mappedControl.label}`,
          exact: true,
        })
        .click();
      await midi.getByLabel('Parameter CC 1', { exact: true }).fill('21');
      await midi.getByLabel('Parameter behavior 1', { exact: true }).click();
      await page
        .getByRole('option', { name: 'Toggle on press', exact: true })
        .click();

      await midi
        .getByRole('button', { name: 'Apply MIDI', exact: true })
        .click();
      await expect
        .poll(async () => (await state()).configured.midi?.channel)
        .toBe(2);
      await expect
        .poll(async () => (await state()).control.midi.error)
        .toBeTruthy();
      expect((await state()).phase).toBe('running');
      expect((await state()).configured.midi.branch_bindings[0]).toMatchObject({
        controller: 64,
        mode: 'gate',
      });

      expect((await state()).configured.midi.parameter_bindings[0]).toEqual({
        target: mappedControl.target,
        controller: 21,
        mode: 'toggle',
      });
      await expect(midi).toBeHidden();
      await openMidi();
      await expandMappings(midi);
      await expect(
        midi.getByText('Disconnected', { exact: true }),
      ).toBeVisible();
      for (const viewport of [
        initialViewport,
        { width: initialViewport.height, height: initialViewport.width },
      ]) {
        await page.setViewportSize(viewport);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await expect(
          midi.getByLabel('MIDI channel', { exact: true }),
        ).toHaveText('2');
        await expect(
          midi.getByLabel('MIDI number 2', { exact: true }),
        ).toHaveValue('20');
        await expect(
          midi.getByLabel('Path Clean behavior', { exact: true }),
        ).toHaveText('CC on/off');

        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: info.outputPath(`scene-midi-${viewport.width}.png`),
          fullPage: true,
        });
      }
      expect(
        (
          await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations,
      ).toEqual([]);

      await midi
        .getByRole('button', { name: 'Disable controller', exact: true })
        .click();
      await expect
        .poll(async () => (await state()).configured.midi ?? null)
        .toBeNull();
      await expect(midi).toBeHidden();
      for (const viewport of [
        initialViewport,
        { width: initialViewport.height, height: initialViewport.width },
      ]) {
        await page.setViewportSize(viewport);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: info.outputPath(`scenes-${viewport.width}.png`),
          fullPage: true,
        });
      }
      expect(
        (
          await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations,
      ).toEqual([]);
    }
    await (await saveCopyButton(page)).click();
    const saveDialog = page.getByRole('dialog', { name: 'Save copy' });
    await saveDialog.getByLabel('Preset name', { exact: true }).fill(name);
    const saved = await saveMixedRig(page, request, saveDialog);
    const savedDoc = await (
      await request.get(`/api/v1/presets/rigs/${saved}`)
    ).json();
    expect(
      savedDoc.manifest.extensions['urn:oxidal:authoring'].draft,
    ).toBeUndefined();
    expect(savedDoc.manifest.extensions['urn:oxidal:authoring'].labels).toEqual(
      document.manifest.extensions['urn:oxidal:authoring'].labels,
    );
    await stopAudio(page);
    await expect.poll(async () => (await state()).phase).toBe('stopped');
    await goTo(page, 'Library');
    await playSavedRig(page, name);
    await expect
      .poll(async () => {
        const s = await state();
        return { phase: s.phase, revision: s.configured?.revision };
      })
      .toEqual({ phase: 'running', revision: saved });
    if (layout === 'scenes') {
      await expect(await branchToggle('Clean')).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(await branchToggle('Lead')).toHaveAttribute(
        'aria-checked',
        'true',
      );
      expect((await state()).control.scene).toBeNull();
      expect(savedDoc.manifest.requiredExtensions).toContain(
        'urn:oxidal:gain:1',
      );
      expect(
        savedDoc.manifest.extensions['urn:oxidal:authoring'].scene_tails,
      ).toBe('preserve');
      expect(
        savedDoc.manifest.oxidal.graph.nodes.filter(
          (n: { kind: string }) => n.kind === 'gain',
        ),
      ).toHaveLength(4);
      expect(
        (
          savedDoc.manifest.extensions['urn:oxidal:scenes:2'] ??
          savedDoc.manifest.extensions['urn:oxidal:scenes:1']
        ).scenes,
      ).toHaveLength(2);
    }
    await command('rig-audio', { kind: 'stop' });
  });
}

test('mixed rig authoring separates guarded amp/cab stages and saves their live settings', async ({
  page,
  request,
}, info) => {
  test.skip(
    process.env.OXIDAL_RIG_QUALIFY_NULL !== '1' ||
      process.env.OXIDAL_GRAPH_QUALIFY_NULL !== '1' ||
      !process.env.OXIDAL_MIXED_TEST_ROOT,
    'Maintained Linux native gate provides verified stage fixture and actual workers',
  );
  test.setTimeout(150000);
  page.setDefaultTimeout(20000);
  const state = async (path = 'rig-audio') =>
    (await request.get(`/api/v1/${path}`)).json();
  const command = async (path: string, action: unknown) => {
    const s = await state(path);
    const response = await request.post(`/api/v1/${path}`, {
      data: { session: s.session, expected_revision: s.revision, action },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  await command('rig-audio', { kind: 'stop' });
  await command('graph-audio', { kind: 'stop' });
  const input = {
    endpoint: 'hw:CARD=Qualification,DEV=0',
    direction: 'capture',
    sample_rate: 48000,
    channels: 2,
    format: 's16',
    period_frames: 128,
    periods: 3,
  };
  const stream = {
    input,
    output: { ...input, direction: 'playback' },
    input_map: [0, 1],
    output_map: [0, 1],
  };
  // Set the already configured mixed owner too: it has precedence over graph settings.
  const previous = await state();
  if (previous.configured) {
    await command('rig-audio', { kind: 'reconfigure', stream });
    await expect.poll(async () => (await state()).phase).toBe('running');
    await command('rig-audio', { kind: 'stop' });
  }
  await command('graph-audio', { kind: 'configure', stream });
  const imported = await request.post('/api/v1/presets', {
    data: readFileSync(
      join(process.env.OXIDAL_MIXED_TEST_ROOT!, 'partition-browser.t3kpreset'),
    ),
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  expect(imported.ok(), await imported.text()).toBe(true);
  const tone = await imported.json();
  await useClassicNavigation(page);
  await page.goto('/#rig');
  if (info.project.name === 'boox-air3c') await setDisplayMode(page, 'epaper');
  await goTo(page, 'Library');
  await openComposer(page, 'effects');
  await page
    .getByRole('button', { name: 'Add saved tone', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: tone.name, exact: true })
    .click();
  const composer = page.getByRole('region', { name: 'Compose rig' });
  const name = `Split ${info.project.name} ${info.retry}`;
  await composer.getByLabel('Preset name', { exact: true }).fill(name);
  await composer
    .getByRole('button', { name: 'Separate amp & cab', exact: true })
    .click();
  let dialog = page.getByRole('dialog', { name: 'Separate amp & cab' });
  await expect(dialog.getByLabel('Amp block')).not.toHaveText('Choose amp');
  await expect(dialog.getByLabel('Cab / IR block')).not.toHaveText(
    'Choose cab',
  );
  await expect(
    dialog.getByRole('button', { name: 'Separate', exact: true }),
  ).toBeDisabled();
  await dialog
    .getByRole('combobox', { name: 'Amp input', exact: true })
    .click();
  await page.getByRole('option', { name: 'Right', exact: true }).click();
  await dialog
    .getByRole('checkbox', { name: 'Confirm amp-head capture' })
    .check();
  const viewport = page.viewportSize()!;
  for (const size of [
    viewport,
    { width: viewport.height, height: viewport.width },
  ]) {
    await page.setViewportSize(size);
    await expect(
      dialog.getByRole('button', { name: 'Separate', exact: true }),
    ).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`split-dialog-${size.width}.png`),
    });
  }
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.setViewportSize(viewport);
  await dialog
    .getByRole('button', { name: 'Keep whole tone', exact: true })
    .click();
  await expect(composer.locator('[data-slot="chain-block"]')).toHaveCount(1);
  await composer
    .getByRole('button', { name: 'Separate amp & cab', exact: true })
    .click();
  dialog = page.getByRole('dialog');
  await dialog
    .getByRole('checkbox', { name: 'Confirm amp-head capture' })
    .check();
  await dialog
    .getByRole('combobox', { name: 'Amp input', exact: true })
    .click();
  await page.getByRole('option', { name: 'Right', exact: true }).click();
  await dialog.getByRole('button', { name: 'Separate', exact: true }).click();
  await expect(composer.locator('[data-slot="chain-block"]')).toHaveCount(2);
  await expect(
    composer.getByLabel(`Move Amp · ${tone.name} later`),
  ).toBeDisabled();
  await composer
    .getByRole('button', { name: 'Add effect', exact: true })
    .click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Search', { exact: true }).fill('Simple amplifier');
  await dialog
    .getByRole('button', { name: 'Simple amplifier', exact: true })
    .click();
  await composer.getByLabel('Move Simple amplifier earlier').click();
  await expect(
    composer.locator('[data-slot="chain-block"]').nth(1),
  ).toContainText('Simple amplifier');
  for (const size of [
    viewport,
    { width: viewport.height, height: viewport.width },
  ]) {
    await page.setViewportSize(size);
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`split-chain-${size.width}.png`),
      fullPage: true,
    });
  }
  // Forge a structurally valid but nonexistent source ID in transit. The actual
  // native worker must reject it, and the editor must retain the correct draft.
  const publishUrl = '**/api/v1/presets/rigs';
  await page.route(publishUrl, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON();
    const manifest = JSON.parse(body.manifest_json);
    for (const instance of manifest.tone3000.instances)
      instance.partition.amp = 'nonexistent-amp';
    body.manifest_json = JSON.stringify(manifest);
    await route.continue({ postData: JSON.stringify(body) });
  });
  await composer
    .getByRole('button', { name: 'Play draft', exact: true })
    .click();
  await expect.poll(async () => (await state()).phase).toBe('failed');
  await expect(composer.getByRole('alert')).toContainText(
    'Choose exactly one NAM amp',
  );
  await expect(composer.locator('[data-slot="chain-block"]')).toHaveCount(3);
  await expect(
    composer.getByRole('button', { name: 'Play draft', exact: true }),
  ).toBeEnabled();
  await expect.poll(async () => (await state()).device_owned).toBe(false);
  await page.unroute(publishUrl);
  await composer
    .getByRole('button', { name: 'Play draft', exact: true })
    .click();
  await expect.poll(async () => (await state()).phase).toBe('running');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  await expect(rig).toBeVisible();
  const document = await (
    await request.get(
      `/api/v1/presets/rigs/${(await state()).configured.revision}`,
    )
  ).json();
  const [amp, cab] = document.manifest.tone3000.instances;
  expect(amp.processingRole).toBe('amp');
  expect(cab.processingRole).toBe('cab');
  expect(amp.partition.input).toBe('right');
  expect(amp.partition.pair).toBe(cab.partition.pair);
  expect(document.manifest.resources).toHaveLength(1);
  expect(document.manifest.resources[0].sha256).toBe(tone.sha256);
  const modelFixtures = await routeProviderModels(
    page,
    process.env.OXIDAL_NATIVE_TEST_MODELS!,
  );
  const changes: { node: string; parameter: string; value: number }[] = [];
  for (const [node, parameter, forbidden] of [
    [amp.id, 'inputLevel', 'outputLevel'],
    [cab.id, 'outputLevel', 'inputLevel'],
  ]) {
    const controls = (await state()).control.controls;
    expect(
      controls.some(
        (c: { target: { kind: string; node: string; parameter: string } }) =>
          c.target.kind === 'native' &&
          c.target.node === node &&
          c.target.parameter === forbidden,
      ),
    ).toBe(false);
    const selected = controls.find(
      (c: { target: { kind: string; node: string; parameter: string } }) =>
        c.target.kind === 'native' &&
        c.target.node === node &&
        c.target.parameter === parameter,
    );
    const value = async () =>
      (await state()).control.controls.find(
        (c: { target: unknown }) =>
          JSON.stringify(c.target) === JSON.stringify(selected.target),
      ).value;
    await rig
      .locator(`[data-node="${node}"]`)
      .getByRole('button')
      .first()
      .click();
    const format = node === amp.id ? 'nam' : 'ir';
    await expect(
      rig.getByRole('button', { name: 'Add NAM', exact: true }),
    ).toHaveCount(0);
    await rig
      .getByRole('button', {
        name: /^Change .+…$/,
      })
      .click();
    const picker = page.getByRole('dialog', { name: 'Choose model' });
    await expect(
      picker.getByRole('button', {
        name: format === 'nam' ? 'Cab / IR' : 'NAM',
        exact: true,
      }),
    ).toHaveCount(0);
    const trending = picker.getByRole('tabpanel', { name: 'Trending' });
    const title =
      format === 'ir'
        ? 'IR audition fixture'
        : modelFixtures.find((f) => f.metadata.format === format)!.metadata
            .title;
    await trending
      .getByRole('button', { name: 'Try ' + title, exact: true })
      .click();
    if (format === 'ir') {
      // A split cabinet requires mono. Reject the stereo provider fixture
      // without replacing the playing sound, then audition the mono fixture.
      await expect(picker.getByRole('alert')).toContainText(
        'previous sound retained',
      );
      expect((await state()).phase).toBe('running');
      await trending
        .getByRole('button', { name: 'Try Mono cabinet', exact: true })
        .click();
    }
    await expect(
      picker.getByRole('status').filter({ hasText: /Auditioning/ }),
    ).toBeVisible();
    await picker.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(picker).toHaveCount(0);
    await expect
      .poll(async () => (await state()).control.model_change?.progress.phase)
      .toBe('applied');
    await expect(
      rig.locator(`[data-node="${node}"]`).getByRole('button').first(),
    ).toContainText(format === 'ir' ? 'Mono cabinet' : title);

    await expect(
      rig.getByRole('button', {
        name: /^Change .+…$/,
      }),
    ).toBeEnabled();
    await rig
      .getByRole('slider', {
        name: format === 'nam' ? /Input level$/ : /Output level$/,
      })
      .last()
      .press('ArrowRight');
    await expect.poll(value).toBeGreaterThan(selected.value);
    changes.push({ node, parameter, value: await value() });
    await rig.getByRole('button', { name: /^Adjust EQ Gain / }).click();
    dialog = page.getByRole('dialog');
    const beforeEq = (await state()).control.eq.find(
      (e: { node: string }) => e.node === node,
    );
    await dialog.getByRole('slider').focus();
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () =>
        (await state()).control.eq.find(
          (e: { node: string }) => e.node === node,
        ),
      )
      .not.toEqual(beforeEq);
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  }
  for (const size of [
    viewport,
    { width: viewport.height, height: viewport.width },
  ]) {
    await page.setViewportSize(size);
    await rig
      .getByRole('button', { name: /^Change .+…$/ })
      .scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await info.attach(`stage-model-controls-${size.width}`, {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  }
  await page.setViewportSize(viewport);
  const savedEq = (await state()).control.eq;
  await (await saveCopyButton(page)).click();
  const saveDialog = page.getByRole('dialog', { name: 'Save copy' });
  await saveDialog.getByLabel('Preset name', { exact: true }).fill(name);
  const saved = await saveMixedRig(page, request, saveDialog);
  const savedDoc = await (
    await request.get(`/api/v1/presets/rigs/${saved}`)
  ).json();
  expect(
    savedDoc.manifest.resources.some(
      (r: { kind: string; sha256: string }) =>
        r.kind === 'tone3000-source' && r.sha256 === tone.sha256,
    ),
  ).toBe(true);
  expect(
    savedDoc.manifest.tone3000.instances.every(
      (n: { origin?: unknown }) => !!n.origin,
    ),
  ).toBe(true);
  expect(savedDoc.manifest.oxidal.lv2).toHaveLength(1);
  for (const change of changes)
    expect(
      savedDoc.manifest.tone3000.instances.find(
        (n: { id: string }) => n.id === change.node,
      ).partition.controls[change.parameter],
    ).toBe(change.value);
  await stopAudio(page);
  await expect.poll(async () => (await state()).phase).toBe('stopped');
  await page.reload();
  await goTo(page, 'Library');
  const recall = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/rig-audio') &&
      response.request().method() === 'POST' &&
      ['start', 'restart'].includes(
        response.request().postDataJSON()?.action?.kind,
      ),
  );
  await playSavedRig(page, name);
  const reply = await recall;
  expect(reply.ok(), await reply.text()).toBe(true);
  await expect
    .poll(async () => (await state()).phase, { timeout: 20000 })
    .toBe('running');
  expect((await state()).configured.revision).toBe(saved);
  expect((await state()).control.eq).toEqual(savedEq);
  for (const change of changes)
    expect(
      (await state()).control.controls.find(
        (c: { target: { kind: string; node: string; parameter: string } }) =>
          c.target.kind === 'native' &&
          c.target.node === change.node &&
          c.target.parameter === change.parameter,
      ).value,
    ).toBe(change.value);
  await expect(rig).toBeVisible();
  // Lifecycle invalidation bypasses the BOOX five-second meter poll.
  await expect(page.getByTestId('resource-state')).toHaveText('Audio running', {
    timeout: 2500,
  });
  for (const size of [
    viewport,
    { width: viewport.height, height: viewport.width },
  ]) {
    await page.setViewportSize(size);
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`split-sounding-${size.width}.png`),
      fullPage: true,
    });
  }
  await stopAudio(page);
  await expect.poll(async () => (await state()).phase).toBe('stopped');
});

test('native editor loads draft structure commands and preserves history', async ({
  page,
  request,
}) => {
  test.skip(
    process.env.OXIDAL_NATIVE_EDITOR !== '1',
    'Explicit native worker required',
  );
  test.setTimeout(60000);
  const imported = await request.post('/api/v1/presets', {
    data: readFileSync(process.env.OXIDAL_NATIVE_TEST_PRESET!),
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  expect(imported.ok()).toBeTruthy();
  const preset = await imported.json();
  await useClassicNavigation(page);
  await page.goto('/#rig');
  await goTo(page, 'Library');
  await openComposer(page, 'tone3000');
  const editor = page.getByRole('region', { name: 'Native preset editor' });
  await expect(editor).toBeVisible();
  await loadNativeDraft(page, editor, preset.sha256);
  const initial = await (await request.get('/api/v1/native')).json();
  const block = initial.block_controls.find(
    (c: { parameter: string }) => c.parameter === 'mix',
  );
  await editor.getByTestId('native-control-browser').locator('summary').click();
  await chooseSelectValue(page, editor.getByLabel('Native control'), block.id);
  await editor
    .locator('summary')
    .filter({ hasText: /^Draft structure$/ })
    .click();
  const structure = editor.getByRole('group', { name: 'Draft structure' });
  await structure
    .getByRole('button', { name: 'Duplicate block', exact: true })
    .click();
  await expect(editor.getByRole('status')).toContainText(
    'Unsaved tone changes',
  );
  const duplicated = await (await request.get('/api/v1/native')).json();
  expect(
    duplicated.layout.left.filter((b: { insert: boolean }) => !b.insert),
  ).toHaveLength(2);
  await structure.getByRole('button', { name: 'Later', exact: true }).click();
  await expect
    .poll(
      async () => (await (await request.get('/api/v1/native')).json()).layout,
    )
    .not.toEqual(duplicated.layout);
  await structure
    .getByRole('button', { name: 'Use stereo chains', exact: true })
    .click();
  await expect(
    structure.getByRole('button', { name: 'Use mono chain', exact: true }),
  ).toBeVisible();
  await structure
    .getByRole('button', { name: 'Move to right chain', exact: true })
    .click();
  const moved = await (await request.get('/api/v1/native')).json();
  expect(
    moved.layout.right.some((b: { id: string }) => b.id === block.block_id),
  ).toBe(true);
  await editor.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect
    .poll(async () => {
      const response = await request.get('/api/v1/native');
      if ([409, 503].includes(response.status())) return false;
      expect(response.ok()).toBe(true);
      const status = await response.json();
      return (
        status.layout?.left.some(
          (b: { id: string }) => b.id === block.block_id,
        ) ?? false
      );
    })
    .toBe(true);
  await editor.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect
    .poll(
      async () => (await (await request.get('/api/v1/native')).json()).layout,
    )
    .toEqual(moved.layout);
  await expect(editor.getByRole('alert')).toHaveCount(0);
});

test('playback lifecycle applies live chain edits and prepared DSP settings before Save', async ({
  page,
  request,
}) => {
  test.skip(
    process.env.OXIDAL_AUDIO_QUALIFY_NULL !== '1',
    'Actual native audio worker required',
  );
  test.setTimeout(90000);
  page.setDefaultTimeout(12000);
  const imported = await request.post('/api/v1/presets', {
    data: readFileSync(process.env.OXIDAL_NATIVE_TEST_PRESET!),
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  expect(imported.ok()).toBe(true);
  const preset = await imported.json();
  let state = await (await request.get('/api/v1/audio')).json();
  const input = {
    endpoint: 'hw:CARD=Qualification,DEV=0',
    direction: 'capture',
    sample_rate: 48000,
    channels: 2,
    format: 's16',
    period_frames: 128,
    periods: 3,
  };
  const started = await request.post('/api/v1/audio', {
    data: {
      session: state.session,
      expected_revision: state.revision,
      action: {
        kind: 'start',
        settings: {
          preset_id: preset.sha256,
          owned: false,
          stream: {
            input,
            output: { ...input, direction: 'playback' },
            input_map: [0, 1],
            output_map: [0, 1],
          },
        },
      },
    },
  });
  expect(started.ok(), await started.text()).toBe(true);
  try {
    await useClassicNavigation(page);
    await page.goto('/#rig');
    const sounding = page.getByRole('region', { name: 'Sounding rig' });
    await expect(sounding).toBeVisible();
    await page.route('**/api/v1/midi/devices', (route) =>
      route.fulfill({
        json: {
          available: true,
          inputs: [
            { id: 'hw:Unavailable,0,0', name: 'Unavailable test controller' },
          ],
          warnings: [],
        },
      }),
    );
    const midi = page.getByRole('dialog', { name: 'MIDI assignments' });
    const openMidi = async () => {
      await (await rigButton(page, 'Preset actions')).click();
      await page.getByRole('button', { name: /^MIDI assignments/ }).click();
      await expect(midi).toBeVisible();
    };
    await openMidi();
    await midi.getByLabel('MIDI input', { exact: true }).click();
    await page
      .getByRole('option', {
        name: 'Unavailable test controller',
        exact: true,
      })
      .click();
    await expandMappings(midi);
    await midi
      .getByRole('button', { name: 'Add parameter mapping', exact: true })
      .click();
    const inputLevel = (
      await (await request.get('/api/v1/audio')).json()
    ).controls.find(
      (control: { target: string }) => control.target === 'inputLevel',
    );
    await midi.getByLabel('MIDI parameter 1', { exact: true }).click();
    await page
      .getByRole('option', {
        name: `native · ${inputLevel.label}`,
        exact: true,
      })
      .click();
    await midi.getByLabel('Parameter CC 1', { exact: true }).fill('21');
    await midi.getByLabel('Parameter behavior 1', { exact: true }).click();
    await page
      .getByRole('option', { name: 'Encoder: offset 64', exact: true })
      .click();
    await midi.getByRole('button', { name: 'Apply MIDI', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/v1/audio')).json()).configured.midi
            ?.parameter_bindings[0].controller,
      )
      .toBe(21);
    await expect(midi).toBeHidden();
    await openMidi();
    await expandMappings(midi);
    await expect(midi.getByText('Disconnected', { exact: true })).toBeVisible();
    await expect(
      midi.getByRole('button', { name: 'Learn CC 1', exact: true }),
    ).toBeDisabled();
    await midi
      .getByRole('button', { name: 'Disable controller', exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/v1/audio')).json()).configured.midi,
      )
      .toBeUndefined();
    await expect(midi).toBeHidden();
    await sounding.locator('[data-slot="chain-block"]').first().click();
    await dismissBlockSheet(page);
    const actions = sounding.getByRole('group', { name: 'Live chain actions' });
    await actions
      .getByRole('button', { name: 'Duplicate block', exact: true })
      .click();
    const count = async () => {
      const current = await (await request.get('/api/v1/audio')).json();
      return current.authoring.layout.left.filter(
        (b: { insert: boolean }) => !b.insert,
      ).length;
    };
    await expect.poll(count).toBe(2);
    await sounding
      .getByRole('button', { name: 'Undo change', exact: true })
      .click();
    await expect.poll(count).toBe(1);
    await sounding
      .getByRole('button', { name: 'Redo change', exact: true })
      .click();
    await expect.poll(count).toBe(2);
    // Engine settings are unit-wide and live in Settings → Audio.
    await goTo(page, 'Settings');
    await selectSettingsSection(page, 'Audio');
    await page.getByRole('tab', { name: 'TONE3000 engine' }).click();
    const settings = page.getByRole('group', {
      name: 'Prepared DSP settings',
    });
    state = await (await request.get('/api/v1/audio')).json();
    const before = state.authoring.settings.find(
      (p: { target: string }) => p.target === 'osEnabled',
    ).value;
    await settings.getByRole('button', { name: /^Oversampling ·/ }).click();
    const dialog = page.getByRole('dialog', {
      name: 'Oversampling',
      exact: true,
    });
    await expect(dialog.getByRole('slider')).toHaveCount(0);
    await dialog
      .getByRole('switch', { name: 'Oversampling', exact: true })
      .click();
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(async () => {
        const current = await (await request.get('/api/v1/audio')).json();
        return current.authoring.settings.find(
          (p: { target: string }) => p.target === 'osEnabled',
        ).value;
      })
      .toBe(1 - before);
    await expect.poll(count).toBe(2);
    state = await (await request.get('/api/v1/audio')).json();
    expect(state.phase).toBe('running');
    expect(state.modified).toBe(true);
    expect(state.configured.working).toHaveLength(64);
  } finally {
    state = await (await request.get('/api/v1/audio')).json();
    await request.post('/api/v1/audio', {
      data: {
        session: state.session,
        expected_revision: state.revision,
        action: { kind: 'stop' },
      },
    });
  }
});

test('mixed rig authoring: local NAM and IR collections audition without provider login and save offline', async ({
  page,
  request,
}) => {
  test.skip(
    process.env.OXIDAL_RIG_QUALIFY_NULL !== '1' ||
      !process.env.OXIDAL_MIXED_TEST_ROOT,
    'Maintained native gate supplies actual mixed worker fixtures',
  );
  test.setTimeout(180000);
  page.setDefaultTimeout(12000);
  await useClassicNavigation(page);
  const root = process.env.OXIDAL_MIXED_TEST_ROOT!;
  const revision = readFileSync(
    join(root, 'mixed-preset-revision'),
    'utf8',
  ).trim();
  const folder = join(root, 'worker-rigs', revision);
  const manifest = JSON.parse(
    readFileSync(join(folder, 'manifest.json'), 'utf8'),
  );
  manifest.name = 'Local file authoring';
  const resources: Record<string, unknown> = {};
  for (const resource of manifest.resources) {
    const imported = await request.post('/api/v1/presets', {
      data: readFileSync(join(folder, resource.path)),
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    expect(imported.ok()).toBe(true);
    resources[resource.id] = {
      kind: 'original',
      preset: (await imported.json()).sha256,
    };
  }
  const published = await request.post('/api/v1/presets/rigs', {
    data: { manifest_json: JSON.stringify(manifest), resources },
  });
  expect(published.ok()).toBe(true);
  const document = await published.json();
  const get = async () => (await request.get('/api/v1/rig-audio')).json();
  const command = async (action: unknown) => {
    const current = await get();
    const response = await request.post('/api/v1/rig-audio', {
      data: {
        session: current.session,
        expected_revision: current.revision,
        action,
      },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  await command({ kind: 'stop' });
  const input = {
    endpoint: 'hw:CARD=Qualification,DEV=0',
    direction: 'capture',
    sample_rate: 48000,
    channels: 2,
    format: 's16',
    period_frames: 128,
    periods: 3,
  };
  await command({
    kind: 'start',
    settings: {
      revision: document.revision,
      stream: {
        input,
        output: { ...input, direction: 'playback' },
        input_map: [0, 1],
        output_map: [0, 1],
      },
      recall: null,
    },
  });
  await expect.poll(async () => (await get()).phase).toBe('running');
  // Provider transport is unavailable; all local uploads, preparation and Save are real.
  await page.route('**/api/v1/tone3000/**', (route) =>
    route.fulfill({ status: 401, json: { error: 'Provider offline' } }),
  );
  await page.goto('/#rig');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  await expect(rig).toBeVisible();
  await rig.locator('[data-node="tone"]').getByRole('button').first().click();

  await rig.getByRole('button', { name: /^Change .+…$/ }).click();
  let picker = page.getByRole('dialog', { name: 'Choose model' });
  await picker
    .getByText('Add a file from this device', { exact: true })
    .click();
  const before = (await get()).control;
  await picker.getByLabel('NAM / IR file', { exact: true }).setInputFiles({
    name: 'broken.nam',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('broken'),
  });
  await picker
    .getByRole('button', { name: 'Audition file', exact: true })
    .click();
  await expect(picker.getByRole('alert')).toContainText('not valid JSON');
  expect((await get()).control.revision).toBe(before.revision);
  expect((await get()).phase).toBe('running');
  const modelRoot = process.env.OXIDAL_NATIVE_TEST_MODELS!;
  const id = readdirSync(modelRoot).find(
    (id) =>
      /^[0-9a-f]{64}$/.test(id) &&
      JSON.parse(readFileSync(join(modelRoot, id, 'metadata.json'), 'utf8'))
        .format === 'nam',
  )!;
  await picker.getByLabel('NAM / IR file', { exact: true }).setInputFiles([
    {
      name: 'My local amp.nam',
      mimeType: 'application/octet-stream',
      buffer: readFileSync(join(modelRoot, id, 'model.nam')),
    },
    {
      name: 'My variant 2.nam',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(
        JSON.stringify({
          version: '0.5.4',
          architecture: 'Linear',
          config: { receptive_field: 1, bias: false },
          sample_rate: 48000,
          weights: [0.5],
        }),
      ),
    },
  ]);
  await picker
    .getByRole('button', { name: 'Audition 2 files', exact: true })
    .click();
  await expect(
    picker.getByRole('status').filter({ hasText: /Auditioning/ }),
  ).toBeVisible();
  await picker.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect
    .poll(async () => (await get()).control.model_change?.progress.phase)
    .toBe('applied');
  const appliedNam = (await get()).control;
  await command({ kind: 'restart' });
  await expect.poll(async () => (await get()).phase).toBe('running');
  await page.reload();
  await expect(rig).toBeVisible();
  await rig.locator('[data-node="tone"]').getByRole('button').first().click();
  await page.getByRole('button', { name: /^All controls/ }).click();
  await page.getByRole('button', { name: 'Undo change', exact: true }).click();
  await expect
    .poll(async () => (await get()).control.controls)
    .toEqual(before.controls);
  await page.getByRole('button', { name: 'Redo change', exact: true }).click();
  await expect
    .poll(async () => (await get()).control.controls)
    .toEqual(appliedNam.controls);

  const variant = page.getByRole('combobox', {
    name: 'Model variant',
    exact: true,
  });
  await variant.click();
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page
    .getByRole('button', { name: 'Next model variant', exact: true })
    .click();
  await expect(variant).toHaveText('My variant 2');
  await command({ kind: 'restart' });
  await page.reload();
  await expect(rig).toBeVisible();
  await rig.locator('[data-node="tone"]').getByRole('button').first().click();

  if (!(await variant.isVisible()))
    await page.getByRole('button', { name: /^All controls/ }).click();
  await expect(variant).toHaveText('My variant 2');
  const beforeAnalysis = (await get()).control.controls;
  await page.getByText('Block spectrum', { exact: true }).click();
  await page
    .getByRole('button', { name: 'Analyze selected block', exact: true })
    .click();
  await expect(
    page.getByRole('img', {
      name: 'Post-EQ spectrum, 20 Hz to 20 kHz, minus 100 to zero dB',
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Stop analysis', exact: true })
    .click();
  expect((await get()).control.controls).toEqual(beforeAnalysis);
  await page.getByText('Block spectrum', { exact: true }).click();
  await page.getByRole('button', { name: 'Add block' }).click();
  await page.getByRole('button', { name: /^Cabinet or room/ }).click();
  await page
    .getByRole('dialog', { name: 'Add IR · position' })
    .getByRole('button', { name: /Left chain · position/ })
    .first()
    .click();
  picker = page.getByRole('dialog', { name: 'Choose model' });
  await picker
    .getByText('Add a file from this device', { exact: true })
    .click();
  await expect(
    picker.getByRole('button', { name: /^Try My local amp/ }).first(),
  ).toBeVisible();
  await picker.getByLabel('NAM / IR file', { exact: true }).setInputFiles({
    name: 'My local cab.wav',
    mimeType: 'audio/wav',
    buffer: readFileSync(join(root, 'split-impulse.wav')),
  });
  await picker
    .getByRole('button', { name: 'Audition file', exact: true })
    .click();
  await expect(picker).toHaveCount(0);
  await expect
    .poll(async () => (await get()).control.model_change?.progress.phase)
    .toBe('applied');
  const edited = (await get()).control;
  await closeControlSheet(page);
  await (await saveCopyButton(page)).click();
  const saveDialog = page.getByRole('dialog', { name: 'Save copy' });
  await saveDialog
    .getByLabel('Preset name', { exact: true })
    .fill('Offline local NAM and IR');
  await saveMixedRig(page, request, saveDialog);
  const saved = (await get()).save.saved_revision;
  await command({ kind: 'stop' });
  await command({
    kind: 'start',
    settings: { ...(await get()).configured, revision: saved, recall: null },
  });
  await expect.poll(async () => (await get()).phase).toBe('running');
  expect(
    (await get()).control.controls.map(
      (c: { target: unknown; value: number }) => ({
        target: c.target,
        value: c.value,
      }),
    ),
  ).toEqual(
    edited.controls.map((c: { target: unknown; value: number }) => ({
      target: c.target,
      value: c.value,
    })),
  );
  expect((await get()).control.eq).toEqual(edited.eq);
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Audio');
  const utilities = page.getByRole('region', {
    name: 'Audio monitoring and output test',
    exact: true,
  });
  const beforeHost = (await get()).control.controls;
  await utilities
    .getByRole('button', { name: 'Monitor input', exact: true })
    .click();
  await expect
    .poll(async () => (await get()).configured.stream.hear_yourself)
    .toBe(false);
  const toneApplied = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/rig-audio') &&
      response.request().method() === 'POST' &&
      response.request().postDataJSON()?.action?.command?.kind === 'test_tone',
  );
  await utilities
    .getByRole('button', { name: 'Output test · quiet', exact: true })
    .click();
  expect((await toneApplied).ok()).toBe(true);
  expect((await get()).control.controls).toEqual(beforeHost);
  await command({ kind: 'restart' });
  await page.reload();
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Audio');
  await expect(
    utilities.getByRole('button', {
      name: 'Input monitoring off',
      exact: true,
    }),
  ).toBeVisible();
  await utilities
    .getByRole('button', { name: 'Input monitoring off', exact: true })
    .click();
  await expect
    .poll(async () => (await get()).configured.stream.hear_yourself)
    .toBe(true);
  await command({ kind: 'stop' });
});

test('live model comparison stays open, waits for application and rejects a changed session', async ({
  page,
  request,
}) => {
  await useClassicNavigation(page);
  const baseline = await (await request.get('/api/v1/audio')).json();
  let audio = {
    ...baseline,
    phase: 'running',
    preset_name: 'Comparison rig',
    controls: [
      {
        target: 'block:amp:enabled',
        label: 'Current amp · left · enabled',
        display: 'On',
        value: 1,
        toggle: true,
      },
    ],
    model_change: null,
  };
  let assignments = 0;
  await page.route('**/api/v1/audio', async (route) => {
    if (route.request().method() === 'POST') {
      const command = route.request().postDataJSON();
      expect(command.expected_revision).toBe(audio.revision);
      expect(command.session).toBe(audio.session);
      expect(command.action.kind).toBe('replace_model');
      assignments++;
      audio = {
        ...audio,
        revision: audio.revision + 1,
        model_change: {
          request: assignments,
          assignment: command.action.assignment,
          phase: 'preparing',
          error: null,
        },
      };
    }
    await route.fulfill({ json: audio });
  });
  await page.route('**/api/v1/tone3000/tones?*', (route) =>
    route.fulfill({
      json: {
        page: Number(new URL(route.request().url()).searchParams.get('page')),
        total_pages: 2,
        data: [
          {
            id: Number(new URL(route.request().url()).searchParams.get('page')),
            title:
              new URL(route.request().url()).searchParams.get('page') === '2'
                ? 'Silver anniversary'
                : 'Comparison amp',
            format: 'nam',
            gear: 'amp',
            license: 'Fixture',
            models_count: 2,
            a2_models_count: 2,
            url: 'https://www.tone3000.com',
            user: { username: 'fixture' },
          },
        ],
      },
    }),
  );
  // Each tone's first model is the one Try plays: tone 1 is clean, tone 2 drives.
  await page.route('**/api/v1/tone3000/models?*', (route) => {
    const tone = Number(
      new URL(route.request().url()).searchParams.get('tone_id'),
    );
    return route.fulfill({
      json: {
        page: 1,
        total_pages: 1,
        data: [
          {
            id: tone,
            tone_id: tone,
            name: tone === 2 ? 'Drive fixture' : 'Clean fixture',
            size: null,
            architecture_version: '2',
          },
        ],
      },
    });
  });
  await page.route('**/api/v1/tone3000/stage', (route) => {
    const id = route.request().postDataJSON().model_id;
    return route.fulfill({
      json: {
        id: String(id).repeat(64),
        tone_id: id,
        model_id: id,
        title: id === 2 ? 'Silver anniversary' : 'Comparison amp',
        name: 'Fixture',
        sha256: String(id).repeat(64),
      },
    });
  });
  await page.goto('/#rig');
  const rig = page.getByRole('region', { name: 'Sounding rig' });
  await rig
    .getByRole('button', { name: /^Current amp TONE3000 · Model(?: |$)/ })
    .click();
  await page.getByRole('button', { name: /^Change(?: .+)?…$/ }).click();
  const picker = page.getByRole('dialog', { name: 'Choose model' });
  await picker.getByRole('radio', { name: 'TONE3000', exact: true }).click();
  await expect(
    picker.getByRole('region', { name: 'On this device' }),
  ).toHaveCount(0);
  await picker.getByRole('tab', { name: 'Favourites' }).click();
  await picker.getByRole('button', { name: 'Show more' }).click();
  await expect(
    picker.getByRole('button', { name: 'Try Silver anniversary' }),
  ).toBeVisible();
  const clean = picker.getByRole('button', { name: 'Try Comparison amp' });
  const drive = picker.getByRole('button', { name: 'Try Silver anniversary' });
  await clean.click();
  await expect.poll(() => assignments).toBe(1);
  // While the device prepares the model, nothing else can be tried.
  await expect(drive).toBeDisabled();
  await expect(picker.getByText('Playing', { exact: true })).toHaveCount(0);
  audio = {
    ...audio,
    revision: audio.revision + 1,
    model_change: { ...audio.model_change, phase: 'applied' },
  };
  await expect(
    picker.getByRole('status').filter({ hasText: 'Auditioning Clean fixture' }),
  ).toBeVisible();
  await expect(picker.getByText('Playing', { exact: true })).toHaveCount(1);
  await expect(clean).toHaveCount(0);
  await drive.click();
  await expect.poll(() => assignments).toBe(2);
  audio = {
    ...audio,
    revision: audio.revision + 1,
    model_change: { ...audio.model_change, phase: 'applied' },
  };
  await expect(
    picker.getByRole('status').filter({ hasText: 'Auditioning Drive fixture' }),
  ).toBeVisible();
  await expect(picker.getByText('Playing', { exact: true })).toHaveCount(1);
  await expect(drive).toHaveCount(0);
  // The model chooser stays a sheet: the dock beside the chain is for the
  // Player, Stems, Sheet, Set list, Tuner and Venue EQ (C2).
  audio = { ...audio, session: 'replacement-session' };
  await expect(clean).toBeDisabled();
  expect(assignments).toBe(2);
  await picker.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(picker).toHaveCount(0);
});

test('mixed rig authoring presents parallel routing and guarded Save on small screens', async ({
  page,
  request,
}, info) => {
  test.skip(
    info.project.name === 'chromium',
    'The wide screen opens routing from the block box (Routing…); the phone project covers this sheet.',
  );
  await useTreeChain(page);
  // Presentation/API contract fixture; no DSP qualification is implied.
  await useClassicNavigation(page);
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
  const ids = ['amp-a', 'amp-b', 'cab'];
  const graph = {
    nodes: ids.map((id) => ({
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
  };
  const document = {
    revision: 'fixture',
    manifest: {
      format: 'oxidal',
      formatVersion: 1,
      id: 'fixture',
      name: 'Parallel sound',
      extensions: {
        'urn:oxidal:authoring': {
          labels: {
            'amp-a': 'x42-comp - Dynamic Compressor with readable name',
          },
        },
      },
      requiredExtensions: [],
      resources: [],
      tone3000: { instances: [] },
      oxidal: {
        graph,
        recall: { tails: 'cut' },
        lv2: ids.map((id) => ({
          id,
          pluginUri: `urn:fixture/${id}`,
          assets: [],
          controls: {},
          requiredFeatures: [],
        })),
      },
    },
  };
  let state = {
    ...baseline,
    phase: 'running',
    device_owned: true,
    configured: {
      revision: 'fixture',
      stream: {
        input,
        output: { ...input, direction: 'playback' },
        input_map: [0, 1],
        output_map: [0, 1],
      },
    },
    control: {
      session: 'sound',
      revision: 1,
      source_revision: 'fixture',
      modified: false,
      buffer_bytes: 1024,
      latency_frames: 0,
      controls: ids.map((node) => ({
        target: { kind: 'bypass', node },
        display: 'Off',
        label: 'Bypass',
        value: 0,
        minimum: 0,
        maximum: 1,
        integer: true,
        toggle: true,
        logarithmic: false,
      })),
    },
  };
  let saves = 0;
  await page.route('**/api/v1/rig-audio', async (route) => {
    if (route.request().method() === 'POST') {
      const action = route.request().postDataJSON().action;
      expect(action.kind).toBe('save');
      expect(action.name).toBe('My parallel sound');
      saves++;
      state = {
        ...state,
        save: {
          running: false,
          source_session: 'sound',
          source_control_revision: state.control.revision,
          saved_revision: 'saved',
        },
      };
    }
    await route.fulfill({ json: state });
  });
  await page.route('**/api/v1/presets/rigs/fixture', (route) =>
    route.fulfill({ json: document }),
  );
  await page.route('**/api/v1/presets/rigs/other', (route) =>
    route.fulfill({ json: { ...document, revision: 'other' } }),
  );
  await page.goto('/#rig');
  if (info.project.name === 'boox-air3c') await setDisplayMode(page, 'epaper');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  await expect(
    page.getByRole('heading', { name: 'Parallel sound', exact: true }),
  ).toHaveCount(1);
  await expect(rig.locator('[data-node]')).toHaveCount(3);
  const a = (await rig.locator('[data-node="amp-a"]').boundingBox())!;
  const b = (await rig.locator('[data-node="amp-b"]').boundingBox())!;
  const cab = (await rig.locator('[data-node="cab"]').boundingBox())!;
  expect(a.x).toBe(b.x);
  expect(b.y).toBeGreaterThan(a.y + a.height);
  if (page.viewportSize()!.width < 768) {
    await expect(rig.locator('.route-canvas')).toHaveAttribute(
      'data-orientation',
      'vertical',
    );
    expect(cab.y).toBeGreaterThan(b.y + b.height);
  } else {
    expect(cab.x).toBeGreaterThan(a.x + a.width);
  }
  await expect(rig.getByRole('group', { name: 'Split · 2 paths' })).toHaveCount(
    1,
  );
  for (const button of await rig.locator('[data-node] button').all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await rig.locator('[data-node="amp-a"] button').click();
  const selected = rig.getByRole('region', {
    name: 'Block controls',
    exact: true,
  });
  // The block box names the block beside its picture; the sheet keeps the
  // name for screen readers only.
  const title = selected.locator('[data-slot=block-panel-identity] h2');
  const titleBox = (await title.boundingBox())!;
  expect(titleBox.width).toBeGreaterThan(160);
  expect(titleBox.height).toBeLessThan(100);
  await expect(title).toHaveCSS('word-break', 'normal');
  if ((page.viewportSize()?.width ?? 0) <= 600) {
    const arrange = selected.getByRole('group', { name: 'Arrange' });
    const toggleBox = (await selected
      .getByRole('switch', { name: /readable name on$/ })
      .boundingBox())!;
    expect(toggleBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
    if (await arrange.count()) {
      const arrangeBox = (await arrange.boundingBox())!;
      expect(arrangeBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
    }
  }
  await page.screenshot({
    path: info.outputPath('mixed-selected-block.png'),
    fullPage: true,
  });
  await page.screenshot({
    path: info.outputPath('mixed-routing-portrait.png'),
    fullPage: true,
  });
  // Save a copy is in More, outside the rig region.
  await (await saveCopyButton(page)).click();
  const dialog = page.getByRole('dialog', { name: 'Save copy' });
  await expect(dialog.getByLabel('Preset name')).toHaveValue(
    'Parallel sound copy',
  );
  const save = dialog.getByRole('button', { name: 'Save', exact: true });
  // The device counts every small change; the preset is still the same one.
  state = { ...state, control: { ...state.control, revision: 2 } };
  await page.waitForResponse('**/api/v1/rig-audio');
  await expect(save).toBeEnabled();
  // Another preset must not be saved under this name.
  const playing = state;
  state = {
    ...state,
    configured: { ...state.configured, revision: 'other' },
    control: { ...state.control, revision: 3, source_revision: 'other' },
  };
  await expect(save).toBeDisabled();
  await expect(dialog.getByRole('status')).toContainText('The rig changed');
  state = { ...playing, control: { ...playing.control, revision: 4 } };
  // Opened again before the page reads this, the dialog would be for the other preset.
  await expect(save).toBeEnabled();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await (await saveCopyButton(page)).click();
  await dialog.getByLabel('Preset name').fill('My parallel sound');
  const viewport = page.viewportSize()!;
  await page.setViewportSize({
    width: viewport.height,
    height: viewport.width,
  });
  await expect
    .poll(() =>
      page.evaluate(
        () => window.document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    .toBe(true);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(saves).toBe(1);
  await page.screenshot({
    path: info.outputPath('mixed-routing-landscape.png'),
    fullPage: true,
  });
});

test('mixed rig authoring keeps a long selected block name on its own row beside four routing buttons', async ({
  page,
  request,
}, info) => {
  // Presentation fixture: three paths, so all four routing buttons show.
  const plugin = {
    name: 'Stereo effect',
    uri: 'urn:fixture:stereo',
    unsupported: null,
    ports: [
      ['in_l', true],
      ['out_l', false],
      ['in_r', true],
      ['out_r', false],
    ].map(([symbol, input], index) => ({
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
    })),
  } as Lv2Plugin;
  const long = 'x42-comp - Dynamic Compressor with a long readable name';
  const effect = (id: string, name = id) => ({
    ...lv2Effect(plugin),
    id,
    name,
  });
  const built = buildRoute(
    'fixture',
    'Three paths',
    [
      {
        kind: 'split',
        split: 'split',
        merge: 'merge',
        gains: [1, 1, 1],
        branches: [[effect('clean')], [effect('dirt', long)], [effect('wash')]],
      },
    ],
    'prof',
  );
  const manifest = JSON.parse(built.manifest_json);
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
  const state = {
    ...baseline,
    phase: 'running',
    device_owned: true,
    configured: {
      revision: 'fixture',
      stream: {
        input,
        output: { ...input, direction: 'playback' },
        input_map: [0, 1],
        output_map: [0, 1],
      },
    },
    control: {
      session: 'sound',
      revision: 1,
      source_revision: 'fixture',
      modified: false,
      buffer_bytes: 1024,
      latency_frames: 0,
      controls: [
        ...[0, 1, 2].flatMap((port) =>
          ['left', 'right'].map((side) => ({
            target: { kind: 'merge', node: `merge-${side}`, port },
            label: 'Level',
            display: '100%',
            toggle: false,
            value: 1,
            minimum: 0,
            maximum: 4,
            integer: false,
            logarithmic: false,
          })),
        ),
        ...['clean', 'dirt', 'wash'].map((node) => ({
          target: { kind: 'bypass', node },
          display: 'Off',
          label: 'Bypass',
          value: 0,
          minimum: 0,
          maximum: 1,
          integer: true,
          toggle: true,
          logarithmic: false,
        })),
      ],
    },
  };
  await page.route('**/api/v1/rig-audio', (route) =>
    route.fulfill({ json: state }),
  );
  await page.route('**/api/v1/presets/rigs/fixture', (route) =>
    route.fulfill({ json: { revision: 'fixture', manifest } }),
  );
  await useClassicNavigation(page);
  await useTreeChain(page);
  await page.goto('/#rig');
  if (info.project.name === 'boox-air3c') await setDisplayMode(page, 'epaper');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  for (const width of [345, 690, 760]) {
    await page.setViewportSize({ width, height: 900 });
    await rig
      .getByRole('group', { name: 'Signal chain' })
      .getByRole('button', { name: long })
      .click();
    const selected = rig.getByRole('region', {
      name: 'Block controls',
      exact: true,
    });
    // The block box names the block on one truncated line, with its full
    // name on hover, and keeps its buttons on their own row below.
    const title = selected.getByRole('heading', { name: long });
    await expect(title).toBeVisible();
    await expect(title).toHaveCSS('text-overflow', 'ellipsis');
    await expect(title).toHaveAttribute('title', long);
    const titleBox = (await title.boundingBox())!;
    expect(titleBox.height).toBeLessThan(48);
    const more = selected.getByRole('button', { name: 'Routing…' });
    expect((await more.boundingBox())!.y).toBeGreaterThanOrEqual(
      titleBox.y + titleBox.height,
    );
    // Routing opens from the box's ⋯ button with all four path actions.
    await more.click();
    const routing = page.getByRole('group', { name: `Routing for ${long}` });
    for (const name of ['Split here', 'Add path', 'Copy path', 'Remove path'])
      await expect(routing.getByRole('button', { name })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(routing).toBeHidden();
    expect(
      await page.evaluate(
        () => window.document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`mixed-selected-long-name-${width}.png`),
      fullPage: true,
    });
  }
});

test('playback lifecycle distinguishes loading and offers readable buffer choices', async ({
  page,
  request,
}, info) => {
  await useClassicNavigation(page);
  await page.route('**/api/v1/audio/change', (route) => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: { phase: 'idle' } });
  });
  const baseline = await (await request.get('/api/v1/audio')).json();
  const input = {
    endpoint: 'hw:fixture',
    direction: 'capture',
    sample_rate: 48000,
    channels: 2,
    format: 's16',
    period_frames: 64,
    periods: 3,
  };
  const audio = {
    ...baseline,
    phase: 'running',
    device_owned: true,
    preset_name: 'Fixture',
    configured: {
      preset_id: 'a'.repeat(64),
      owned: false,
      stream: {
        input,
        output: { ...input, direction: 'playback' },
        input_map: [0, 1],
        output_map: [0, 1],
      },
    },
  };
  let release = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/audio', async (route) => {
    expect(route.request().method()).toBe('GET');
    await ready;
    await route.fulfill({ json: audio });
  });
  await page.goto('/#rig');
  await goTo(page, 'Settings');
  await expect(
    page.getByText('Reading audio settings…', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Audio playback is unavailable/)).toHaveCount(0);
  release();
  await expect(
    page.getByRole('button', { name: 'Stop audio', exact: true }),
  ).toBeVisible();
  const group = page.getByRole('region', { name: 'Adjust current session' });
  // The common buffers show side by side (C2), the current one chosen.
  const buffer = group.getByRole('radiogroup', {
    name: 'Session buffer',
    exact: true,
  });
  await expect(
    buffer.getByRole('radio', { name: '64', exact: true }),
  ).toHaveAttribute('aria-checked', 'true');
  await buffer.getByRole('radio', { name: '256', exact: true }).click();
  await expect(group.getByText(/one period 5\.33 ms/)).toBeVisible();
  await expect(
    group.getByRole('button', { name: 'Apply and restart audio' }),
  ).toBeEnabled();
  // Interface routing is a disclosure under Device, above the session card.
  const controls = page.getByRole('region', { name: 'Playback controls' });
  await controls.getByText('Interface routing', { exact: true }).click();
  const left = (await controls
    .getByLabel('Session input left channel')
    .boundingBox())!;
  const right = (await controls
    .getByLabel('Session input right channel')
    .boundingBox())!;
  expect(Math.abs(left.y - right.y)).toBeLessThan(2);
  expect(right.x).toBeGreaterThan(left.x);
  await group.getByRole('button', { name: 'Reset changes' }).click();
  await expect(
    buffer.getByRole('radio', { name: '64', exact: true }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    group.getByRole('button', { name: 'Apply and restart audio' }),
  ).toBeDisabled();
  await page.screenshot({
    path: info.outputPath('audio-settings-portrait.png'),
    fullPage: true,
  });
  const viewport = page.viewportSize()!;
  await page.setViewportSize({
    width: viewport.height,
    height: viewport.width,
  });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
});

test('native preset library keeps originals accessible when saved copies cannot be read', async ({
  page,
}) => {
  await useClassicNavigation(page);
  let fail = true;
  await page.route('**/api/v1/presets', (route) =>
    route.fulfill({
      json: {
        presets: [
          {
            sha256: 'a'.repeat(64),
            name: 'Available original',
            source_id: 'fixture',
            framing: 'legacy',
            size_bytes: 600,
            embedded_bytes: 0,
            playback_available: false,
            parameter_count: 0,
            block_count: 0,
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/presets/catalog', async (route) => {
    if (fail && route.request().method() === 'GET')
      return route.fulfill({
        status: 503,
        json: { error: 'Unavailable fixture' },
      });
    await route.continue();
  });
  await page.goto('/#rig');
  await goTo(page, 'Library');
  await expect(page.getByText('Saved copies could not be read.')).toBeVisible();
  await expect(
    page.getByRole('searchbox', { name: 'Search presets' }),
  ).toBeEnabled();
  // Originals live in TONE3000 and stay playable while Mine's copies fail.
  await selectWorkspaceSection(page, 'Library', 'TONE3000');
  await openImportedTone3000(page);
  await expect(
    page.getByRole('button', { name: 'Play Available original' }),
  ).toBeEnabled();
  await selectWorkspaceSection(page, 'Library', 'Mine');
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Saved copies could not be read.')).toHaveCount(
    0,
  );
});

test('device portrait shared NAM and IR library imports, searches and previews without changing audio', async ({
  page,
}, info) => {
  await useClassicNavigation(page);
  test.setTimeout(90000);
  const prefix = `IR library ${info.project.name}`;
  const endpoint = '/api/v1/models/local';
  for (let i = 0; i < 3; i++) {
    const response = await page.request.post(
      `${endpoint}?name=${encodeURIComponent(`${prefix} ${i}.wav`)}`,
      {
        data: Buffer.from('RIFF\x04\x00\x00\x00WAVE', 'binary'),
        headers: { 'Content-Type': 'application/octet-stream' },
      },
    );
    expect(response.status()).toBe(201);
  }
  await page.goto('/#rig');
  await goTo(page, 'Library');
  await openSounds(page);
  const library = page.getByRole('region', { name: 'Tones and IRs library' });
  const search = library.getByRole('searchbox', { name: 'Search models' });
  const found = (name: string) =>
    library
      .getByRole('region', { name: 'On this device' })
      .getByRole('button', { name: new RegExp(`^${name}( |$)`) });
  // NAM captures and IRs share one list and one search.
  await search.fill(prefix);
  await expect(found(`${prefix} 0`)).toBeVisible();
  await expect(found(`${prefix} 2`)).toBeVisible();
  await search.fill(`${prefix} 2`);
  await expect(found(`${prefix} 2`)).toBeVisible();
  await expect(found(`${prefix} 0`)).toHaveCount(0);
  await library.getByRole('button', { name: 'Import…', exact: true }).click();
  const importer = page.getByRole('dialog', {
    name: 'Import captures and IRs',
  });
  const chooser = page.waitForEvent('filechooser');
  await importer
    .getByRole('button', { name: 'Choose files', exact: true })
    .click();
  await (
    await chooser
  ).setFiles({
    name: `${prefix}.nam`,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('{"architecture":"Linear","weights":[1]}'),
  });
  await expect(page.getByText(/Import complete: 1 of 1 files/)).toBeVisible();
  if (await importer.isVisible())
    await importer.getByRole('button', { name: 'Close dialog' }).click();
  await search.fill(`${prefix}.nam`.replace('.nam', ''));
  const audioBeforePreview = await (
    await page.request.get('/api/v1/audio')
  ).json();
  await library
    .getByRole('button', { name: `Try ${prefix}`, exact: true })
    .click();
  const preview = page.getByRole('dialog', {
    name: 'Model preview',
    exact: true,
  });
  await expect(preview).toBeVisible();
  const previewAccessibility = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .analyze();
  expect(previewAccessibility.violations).toEqual([]);
  await preview
    .getByRole('button', { name: 'Close dialog', exact: true })
    .click();
  // Looking at a file never changes the playing sound.
  expect(await (await page.request.get('/api/v1/audio')).json()).toEqual(
    audioBeforePreview,
  );
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    )
    .toBe(true);
  if (info.project.name === 'boox-air3c') await setDisplayMode(page, 'epaper');
  await expectWorkspaceSection(page, 'Library', 'Tones and IRs');
  const accessibility = await new AxeBuilder({ page })
    .include('[aria-label="Tones and IRs library"]')
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await search.fill('unmatched-library-query');
  await expect(
    library.getByText('Nothing on this device matches.'),
  ).toBeVisible();
  await expect(
    library.getByRole('button', { name: 'Clear filters' }),
  ).toBeVisible();
});

test('device portrait permanent deletion previews a disposable preset and keeps independent files', async ({
  page,
  request,
}, info) => {
  await useClassicNavigation(page);
  // TONE3000 originals no longer live in the Set list; a preset of your own
  // shares the same permanent-deletion review.
  const manifest = {
    format: 'oxidal.preset',
    formatVersion: 1,
    id: randomUUID(),
    name: `DelTest ${info.project.name}`,
    tone3000: { instances: [] },
    oxidal: {
      graph: {
        nodes: [
          { id: 'in', kind: 'input', audioInputs: 0, audioOutputs: 2 },
          { id: 'out', kind: 'output', audioInputs: 2, audioOutputs: 0 },
        ],
        edges: [
          { from: { node: 'in', port: 0 }, to: { node: 'out', port: 0 } },
          { from: { node: 'in', port: 1 }, to: { node: 'out', port: 1 } },
        ],
      },
      lv2: [],
      recall: { tails: 'cut' },
    },
    resources: [],
    extensions: {},
    requiredExtensions: [],
  };
  const imported = await request.post('/api/v1/presets/rigs', {
    data: { manifest_json: JSON.stringify(manifest), resources: {} },
  });
  expect(imported.ok(), await imported.text()).toBe(true);
  const preset = await imported.json();
  const independentName = `keep-delete-test-${info.project.name}.nam`;
  const independent = await request.post(
    `/api/v1/models/local?name=${independentName}`,
    {
      data: Buffer.from('{"architecture":"Linear","weights":[1,2,3]}'),
      headers: { 'Content-Type': 'application/octet-stream' },
    },
  );
  expect(independent.ok()).toBe(true);
  const asset = await independent.json();
  await page.goto('/#library');
  await selectWorkspaceSection(page, 'Library', 'Set list');
  // Manage presets lives in the set list's More menu.
  await page
    .getByRole('button', { name: 'More set list actions', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Manage presets' }).click();
  const row = page.locator(
    `[data-library-kind="rig"][data-library-entry="${preset.revision}"]`,
  );
  await row.getByRole('button', { name: /^Preset options:/ }).click();
  await page
    .getByRole('button', { name: 'Review deletion', exact: true })
    .click();
  const dialog = page.getByRole('dialog', {
    name: 'Delete preset',
    exact: true,
  });
  await expect(
    dialog.getByText('Separate NAM and IR files stay in Library.'),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Delete permanently', exact: true }),
  ).toBeEnabled();
  const before = await request.get(`/api/v1/presets/rigs/${preset.revision}`);
  expect(before.ok()).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (await new AxeBuilder({ page }).include('[role="dialog"]').analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({
    path: info.outputPath('permanent-delete-preview.png'),
    fullPage: true,
  });
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(
    (await request.get(`/api/v1/presets/rigs/${preset.revision}`)).ok(),
  ).toBe(true);
  await row.getByRole('button', { name: /^Preset options:/ }).click();
  await page
    .getByRole('button', { name: 'Review deletion', exact: true })
    .click();
  await dialog
    .getByRole('button', { name: 'Delete permanently', exact: true })
    .click();
  await expect(
    dialog.getByText('Preset deleted.', { exact: true }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(row).toHaveCount(0);
  const models = await (
    await request.get(
      `/api/v1/models/local?all=true&format=nam&query=${independentName}`,
    )
  ).json();
  expect(models.data.some((m: { id: string }) => m.id === asset.id)).toBe(true);
  // The independent file is this test's own: delete it too.
  const removal = await (
    await request.get(`/api/v1/models/local/removal?id=${asset.id}`)
  ).json();
  const removed = await request.post('/api/v1/models/local/removal', {
    data: { id: asset.id, expected_preview: removal.token },
  });
  expect(removed.ok(), await removed.text()).toBe(true);
});

test('device portrait TONE3000 original deletes from its row after a review', async ({
  page,
  request,
}) => {
  const bytes = Buffer.from(
    readFileSync(new URL('authored-legacy.t3kpreset', fixtures)),
  );
  const offset = bytes.indexOf(Buffer.from('Fixture'));
  expect(offset).toBeGreaterThan(0);
  bytes.write('DelOrg', offset, 'utf8');
  const imported = await request.post('/api/v1/presets', {
    data: bytes,
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  expect(imported.ok()).toBe(true);
  const preset = await imported.json();
  await page.goto('/#library/tone3000');
  await openImportedTone3000(page);
  const row = page.locator(`[data-testid="preset-${preset.sha256}"]`);
  await row.getByRole('button', { name: /^More for / }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  const dialog = page.getByRole('dialog', {
    name: 'Delete preset',
    exact: true,
  });
  await expect(
    dialog.getByRole('button', { name: 'Delete permanently', exact: true }),
  ).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(
    (await request.get(`/api/v1/presets/${preset.sha256}/original`)).ok(),
  ).toBe(true);
  await row.getByRole('button', { name: /^More for / }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  await dialog
    .getByRole('button', { name: 'Delete permanently', exact: true })
    .click();
  await expect(
    dialog.getByText('Preset deleted.', { exact: true }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(row).toHaveCount(0);
  expect(
    (await request.get(`/api/v1/presets/${preset.sha256}/original`)).ok(),
  ).toBe(false);
});

test('device portrait set-list drag and keyboard order agree with picker and Perform', async ({
  page,
  request,
}, info) => {
  await useClassicNavigation(page);
  test.setTimeout(60000);
  const rigName = `Set-list ${info.project.name}`;
  const secondName = `Set-list peer ${info.project.name}`;
  const manifest = {
    format: 'oxidal.preset',
    formatVersion: 1,
    id: randomUUID(),
    name: rigName,
    tone3000: { instances: [] },
    oxidal: {
      graph: {
        nodes: [
          { id: 'in', kind: 'input', audioInputs: 0, audioOutputs: 2 },
          { id: 'out', kind: 'output', audioInputs: 2, audioOutputs: 0 },
        ],
        edges: [
          { from: { node: 'in', port: 0 }, to: { node: 'out', port: 0 } },
          { from: { node: 'in', port: 1 }, to: { node: 'out', port: 1 } },
        ],
      },
      lv2: [],
      recall: { tails: 'cut' },
    },
    resources: [],
    extensions: {},
    requiredExtensions: [],
  };
  const published = await request.post('/api/v1/presets/rigs', {
    data: { manifest_json: JSON.stringify(manifest), resources: {} },
  });
  expect(published.ok(), await published.text()).toBe(true);
  const rig = await published.json();
  const secondPublished = await request.post('/api/v1/presets/rigs', {
    data: {
      manifest_json: JSON.stringify({
        ...manifest,
        id: randomUUID(),
        name: secondName,
      }),
      resources: {},
    },
  });
  expect(secondPublished.ok(), await secondPublished.text()).toBe(true);
  const second = await secondPublished.json();
  const catalog = async () =>
    (await request.get('/api/v1/presets/catalog')).json();
  const setListOrder = async () =>
    (await catalog()).items
      .filter((i: { in_set_list: boolean }) => i.in_set_list)
      .map((i: { id: string }) => i.id);
  const place = async (
    kind: string,
    id: string,
    before: { kind: string; id: string } | null,
  ) => {
    const current = await catalog();
    const response = await request.post('/api/v1/presets/catalog', {
      data: {
        expected_revision: current.revision,
        entry_kind: kind,
        id,
        action: { kind: 'place', before },
      },
    });
    expect(response.ok(), await response.text()).toBe(true);
  };
  const first = (await catalog()).items.find(
    (i: {
      id: string;
      kind: string;
      origin: string;
      archived: boolean;
      in_set_list: boolean;
    }) =>
      (i.kind === 'original' || i.kind === 'rig') &&
      i.in_set_list &&
      i.id !== rig.revision &&
      i.id !== second.revision &&
      !i.archived,
  );
  await place(
    'rig',
    rig.revision,
    first ? { kind: first.kind, id: first.id } : null,
  );
  await place('rig', second.revision, { kind: 'rig', id: rig.revision });
  const audioBefore = await (await request.get('/api/v1/audio')).json();
  await page.goto('/#library');
  await selectWorkspaceSection(page, 'Library', 'Set list');
  // Manage presets lives in the set list's More menu.
  await page
    .getByRole('button', { name: 'More set list actions', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Manage presets' }).click();
  const management = page.getByRole('region', {
    name: 'Set list',
    exact: true,
  });
  const peer = management.locator(
    `[data-library-kind="rig"][data-library-entry="${second.revision}"]`,
  );
  const scenes = management.locator(
    `[data-library-kind="rig"][data-library-entry="${rig.revision}"]`,
  );
  await peer
    .getByRole('button', { name: `Move ${secondName} down`, exact: true })
    .click();
  await expect
    .poll(async () => (await setListOrder()).slice(0, 2))
    .toEqual([rig.revision, second.revision]);
  const handle = peer.getByRole('button', {
    name: `Drag ${secondName}`,
    exact: true,
  });
  const sourceBox = (await handle.boundingBox())!;
  const targetBox = (await scenes.boundingBox())!;
  const pointer = {
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: sourceBox.x + sourceBox.width / 2,
    clientY: sourceBox.y + sourceBox.height / 2,
  };
  await handle.dispatchEvent('pointerdown', pointer);
  await page.waitForTimeout(350);
  await handle.dispatchEvent('pointermove', {
    ...pointer,
    clientY: targetBox.y + 10,
  });
  await handle.dispatchEvent('pointerup', {
    ...pointer,
    clientY: targetBox.y + 10,
  });
  await expect
    .poll(async () => (await setListOrder()).slice(0, 2))
    .toEqual([second.revision, rig.revision]);
  await handle.press('ArrowDown');
  await expect
    .poll(async () => (await setListOrder()).slice(0, 2))
    .toEqual([rig.revision, second.revision]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .include('section[aria-label="Library"]')
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({
    path: info.outputPath('set-list-library.png'),
    fullPage: true,
  });
  // A read-only playback transport fixture exposes the same real catalog in Rig.
  // No audio command is sent or hardware playback claimed by this UI check.
  await page.route('**/api/v1/audio', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const body = { ...audioBefore };
    const input = {
      endpoint: 'hw:CARD=Test,DEV=0',
      direction: 'capture',
      sample_rate: 48000,
      channels: 2,
      format: 's16',
      period_frames: 128,
      periods: 3,
    };
    Object.assign(body, {
      phase: 'running',
      device_owned: true,
      preset_name: secondName,
      configured: {
        preset_id: second.revision,
        owned: false,
        draft: false,
        stream: {
          input,
          output: { ...input, direction: 'playback' },
          input_map: [0, 1],
          output_map: [0, 1],
          levels: { input_trim_db: 0, output_level_db: 0 },
          hear_yourself: true,
        },
      },
    });
    await route.fulfill({ json: body });
  });
  await goTo(page, 'Rig');
  await page
    .getByRole('button', { name: /^Playing preset:/ })
    .filter({ hasText: secondName })
    .click();
  const picker = page.getByRole('dialog', {
    name: 'Choose a preset',
    exact: true,
  });
  await expect
    .poll(async () =>
      (
        await picker
          .locator('[data-preset] > span:first-child')
          .allTextContents()
      ).slice(0, 2),
    )
    .toEqual([rigName, secondName]);
  const pickerTitles = picker.locator('[data-preset] > span:first-child');
  for (let index = 0; index < 2; index += 1) {
    const box = await pickerTitles.nth(index).boundingBox();
    expect(box?.width).toBeGreaterThan(120);
    expect(
      await pickerTitles.nth(index).evaluate((element) => ({
        overflowWrap: getComputedStyle(element).overflowWrap,
        wordBreak: getComputedStyle(element).wordBreak,
      })),
    ).toEqual({ overflowWrap: 'break-word', wordBreak: 'normal' });
  }
  await page.screenshot({
    path: info.outputPath('preset-picker.png'),
    fullPage: true,
  });
  await picker
    .getByRole('button', { name: 'Close dialog', exact: true })
    .click();
  // Perform is a header button on every preset kind (7.15).
  await page.getByRole('button', { name: 'Perform view', exact: true }).click();
  await page
    .getByRole('group', { name: 'Perform view', exact: true })
    .getByRole('button', { name: 'Presets', exact: true })
    .click();
  await expect
    .poll(async () =>
      (
        await page.locator('[data-slot="preset-pad-name"]').allTextContents()
      ).slice(0, 2),
    )
    .toEqual([rigName, secondName]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath('set-list-perform.png'),
    fullPage: true,
  });
  expect(await (await request.get('/api/v1/audio')).json()).toEqual(
    audioBefore,
  );
});

test('device portrait preset details edit and category search never recall audio', async ({
  page,
  request,
}, info) => {
  const bytes = Buffer.from(
    readFileSync(new URL('authored-legacy.t3kpreset', fixtures)),
  );
  bytes.write(
    info.project.name.slice(0, 7).padEnd(7, 'x'),
    bytes.indexOf(Buffer.from('Fixture')),
    'utf8',
  );
  const imported = await (
    await request.post('/api/v1/presets', { data: bytes })
  ).json();
  const audioBefore = await (await request.get('/api/v1/audio')).json();
  const rigBefore = await (await request.get('/api/v1/rig-audio')).json();
  const commands: string[] = [];
  page.on('request', (r) => {
    if (
      r.method() === 'POST' &&
      /\/api\/v1\/(audio|rig-audio|graph-audio|native)$/.test(
        new URL(r.url()).pathname,
      )
    )
      commands.push(r.url());
  });
  await page.goto('/#library/tone3000');
  await openImportedTone3000(page);
  await page
    .getByTestId(`preset-${imported.sha256}`)
    .getByRole('button', { name: /^Details:/ })
    .click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Description' });
  await expect(dialog.getByText('No description yet.')).toBeVisible();
  await dialog
    .getByRole('button', { name: 'Edit details', exact: true })
    .click();
  await dialog
    .getByLabel('Description', { exact: true })
    .fill('Warm neck pickup\nA quiet ambient starting point.');
  await dialog.getByLabel('Categories', { exact: true }).fill('Ambient, Clean');
  await dialog
    .getByRole('button', { name: 'Save details', exact: true })
    .click();
  await expect(dialog.getByText(/Warm neck pickup/)).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .include('[role="dialog"]')
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath('preset-details.png'),
    fullPage: true,
  });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page
    .getByRole('searchbox', { name: 'Search presets', exact: true })
    .fill('neck pickup');
  await expect(
    page.getByRole('button', { name: `Play ${imported.name}`, exact: true }),
  ).toBeVisible();
  await page.getByLabel('Category', { exact: true }).click();
  await page.getByRole('option', { name: 'Ambient', exact: true }).click();
  await expect(
    page.getByRole('button', { name: `Play ${imported.name}`, exact: true }),
  ).toBeVisible();
  await page.reload();
  await page
    .getByTestId(`preset-${imported.sha256}`)
    .getByRole('button', { name: /^Details:/ })
    .click();
  await expect(
    page
      .getByRole('dialog')
      .filter({ hasText: 'Description' })
      .getByText(/Warm neck pickup/),
  ).toBeVisible();
  expect(commands).toEqual([]);
  expect(await (await request.get('/api/v1/audio')).json()).toEqual(
    audioBefore,
  );
  expect(await (await request.get('/api/v1/rig-audio')).json()).toEqual(
    rigBefore,
  );
});

/* ---------- Rig canvas: a mocked unit that rebuilds. ---------- */

const canvasPlugin = (name: string) =>
  ({
    name,
    uri: `urn:fixture:${name.toLowerCase()}`,
    unsupported: null,
    ports: (
      [
        ['in_l', true],
        ['out_l', false],
        ['in_r', true],
        ['out_r', false],
      ] as const
    ).map(([symbol, input], index) => ({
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
    })),
  }) as Lv2Plugin;
const canvasPlugins = ['Echo', 'Hall', 'Verb'].map(canvasPlugin);
const canvasEffect = (name: string) => ({
  ...lv2Effect(canvasPlugins.find((p) => p.name === name)!),
  id: name.toLowerCase(),
  name,
});
/** Routing opens from the block box's ⋯ button on every screen size. */
async function openRouting(page: Page, rig: Locator, name: string) {
  await rig.getByRole('button', { name: 'Routing…' }).click();
  const routing = page.getByRole('group', { name: `Routing for ${name}` });
  await expect(routing).toBeVisible();
  return routing;
}
async function closeRouting(page: Page, routing: Locator) {
  await page.keyboard.press('Escape');
  await expect(routing).toBeHidden();
}

type CanvasManifest = {
  oxidal: {
    graph: {
      nodes: { id: string; kind: string; inputGains?: number[] }[];
      edges: unknown[];
    };
  };
  extensions: Record<string, unknown>;
};

/**
 * The unit for the rig canvas: the sounding preset's state follows its
 * manifest, a publish becomes the sounding revision, and control writes stick.
 * Presentation/API contract fixture; no DSP qualification is implied.
 */
async function mockCanvasUnit(
  page: Page,
  request: APIRequestContext,
  manifest: CanvasManifest,
  scene?: string,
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
  const documents = new Map<string, CanvasManifest>([['canvas-0', manifest]]);
  const published: CanvasManifest[] = [];
  const writes: { node: string; port: number; value: number }[] = [];
  const values = new Map<string, number>();
  let revision = 'canvas-0';
  let controlRevision = 1;
  const state = () => {
    const current = documents.get(revision)!;
    const nodes = current.oxidal.graph.nodes;
    return {
      ...baseline,
      phase: 'running',
      device_owned: true,
      configured: {
        revision,
        stream: {
          input,
          output: { ...input, direction: 'playback' },
          input_map: [0, 1],
          output_map: [0, 1],
        },
      },
      control: {
        session: 'canvas',
        prepared:
          revision === 'canvas-0'
            ? []
            : [
                {
                  revision: 'canvas-0',
                  name: 'Plain',
                  modified: false,
                  error: null,
                },
              ],
        revision: controlRevision,
        source_revision: revision,
        modified: false,
        buffer_bytes: 1024,
        latency_frames: 0,
        ...(scene
          ? {
              scene,
              scenes: readScenes(
                current as unknown as Parameters<typeof readScenes>[0],
              ),
            }
          : {}),
        controls: [
          ...nodes
            .filter((n) => n.kind === 'merge' && !n.id.endsWith('-mono'))
            .flatMap((n) =>
              n.inputGains!.map((gain, port) => ({
                target: { kind: 'merge', node: n.id, port },
                label: 'Level',
                display: '100%',
                toggle: false,
                value: values.get(`${n.id}:${port}`) ?? gain,
                minimum: 0,
                maximum: 4,
                integer: false,
                logarithmic: false,
              })),
            ),
          ...nodes
            .filter((n) => n.kind === 'lv2')
            .map((n) => ({
              target: { kind: 'bypass', node: n.id },
              display: 'Off',
              label: 'Bypass',
              value: 0,
              minimum: 0,
              maximum: 1,
              integer: true,
              toggle: true,
              logarithmic: false,
            })),
        ],
      },
    };
  };
  await page.route('**/api/v1/rig-audio', async (route) => {
    if (route.request().method() === 'POST') {
      const action = route.request().postDataJSON().action;
      if (action.kind === 'start') revision = action.settings.revision;
      if (action.kind === 'switch') revision = action.command.revision;
      if (action.kind === 'control' && action.command.target.kind === 'merge') {
        const { node, port } = action.command.target;
        writes.push({ node, port, value: action.command.value });
        values.set(`${node}:${port}`, action.command.value);
        controlRevision++;
      }
    }
    await route.fulfill({ json: state() });
  });
  await page.route('**/api/v1/plugins/lv2*', (route) =>
    route.fulfill({ json: { sample_rate: 48000, plugins: canvasPlugins } }),
  );
  await page.route(/\/api\/v1\/presets\/rigs(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON();
    const next = JSON.parse(body.manifest_json) as CanvasManifest;
    published.push(next);
    revision = `canvas-${published.length}`;
    documents.set(revision, next);
    controlRevision++;
    await route.fulfill({ json: { revision, manifest: next } });
  });
  await page.route(/\/api\/v1\/presets\/rigs\/canvas-\d+$/, (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    return route.fulfill({
      json: { revision: id, manifest: documents.get(id) },
    });
  });
  return {
    published,
    writes,
    /** The sounding preset's routing, as block ids. */
    route: () => chainRoute(documents.get(revision)!.oxidal.graph as never),
  };
}

test('tree keeps sparse parallel wires and path labels clear', async ({
  page,
  request,
}, info) => {
  await useClassicNavigation(page);
  test.skip(
    info.project.name !== 'chromium',
    'The horizontal laptop tree exposes the long parallel connector lanes.',
  );
  await useTreeChain(page);
  const block = (name: string, id: string) => ({
    ...canvasEffect(name),
    id,
  });
  const route: Route = [
    {
      kind: 'split',
      split: 'sparse-split',
      merge: 'sparse-merge',
      gains: [1, 0.8, 0.6, 0.4],
      branches: [
        [block('Echo', 'echo-a')],
        [block('Echo', 'echo-b'), block('Hall', 'hall-b')],
        [
          block('Echo', 'echo-c'),
          block('Hall', 'hall-c'),
          block('Verb', 'verb-c'),
        ],
        [block('Verb', 'verb-d')],
      ],
    },
    block('Hall', 'shared-hall'),
  ];
  await mockCanvasUnit(
    page,
    request,
    JSON.parse(
      buildRoute('canvas', 'Sparse parallel', route, 'prof').manifest_json,
    ),
  );
  await page.goto('/#rig');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  const split = rig.getByRole('group', { name: 'Split · 4 paths' });
  await expect(split).toBeVisible();

  // Geometry alone missed disappearing wires: their dashes are a background,
  // which needs height and a visible colour with and without motion.
  const canvas = split.locator('xpath=ancestor::*[@data-orientation][1]');
  await expect(canvas).toHaveAttribute('data-flowing');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const wires = split.locator('.route-link');
  const paintedWires = await wires.evaluateAll((elements) =>
    elements.map((element) => {
      const style = getComputedStyle(element, '::before');
      const height = parseFloat(style.height);
      const border =
        parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      return {
        width: parseFloat(style.width),
        paintHeight:
          style.backgroundOrigin === 'border-box' ? height : height - border,
        background: style.backgroundImage,
      };
    }),
  );
  for (const wire of paintedWires) {
    expect(wire.width).toBeGreaterThan(0);
    expect(wire.paintHeight).toBeGreaterThan(0);
    expect(wire.background).toContain('repeating-linear-gradient');
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect
    .poll(() =>
      wires.evaluateAll(
        (elements) =>
          elements.length > 0 &&
          elements.every((element) => {
            const style = getComputedStyle(element, '::before');
            return (
              parseFloat(style.height) > 0 &&
              /repeating-linear-gradient\(90deg, (oklab|color|rgb)\(/.test(
                style.backgroundImage,
              ) &&
              !style.backgroundImage.includes('90deg, rgba(0, 0, 0, 0)') &&
              style.animationName === 'none'
            );
          }),
      ),
    )
    .toBe(true);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await canvas.evaluate((element) => element.removeAttribute('data-flowing'));
  for (const wire of await wires.evaluateAll((elements) =>
    elements.map((element) => {
      const style = getComputedStyle(element, '::before');
      return {
        dashes: style.backgroundImage,
        height: parseFloat(style.height),
      };
    }),
  )) {
    expect(wire.height).toBeGreaterThan(0);
    expect(wire.dashes).toMatch(
      /repeating-linear-gradient\(90deg, (oklab|color|rgb)\(/,
    );
  }
  await canvas.evaluate((element) =>
    element.setAttribute('data-flowing', 'true'),
  );

  const lanes = split.locator(':scope > .route-path > [data-line]');
  await expect(lanes).toHaveCount(4);
  const laneBoxes = await lanes.evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top };
    }),
  );
  expect(Math.max(...laneBoxes.map((box) => box.right))).toBeCloseTo(
    Math.min(...laneBoxes.map((box) => box.right)),
    0,
  );

  const joins = split.locator(
    ':scope > .route-path > [data-line] > .route-link:last-child',
  );
  await expect(joins).toHaveCount(4);
  const joinRights = await joins.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().right),
  );
  expect(Math.max(...joinRights)).toBeCloseTo(Math.min(...joinRights), 0);

  const labels = split.locator(':scope > .route-path > [data-path-label]');
  const labelBoxes = await labels.evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { left: box.left, bottom: box.bottom };
    }),
  );
  labelBoxes.forEach((label, index) => {
    expect(label.left).toBeGreaterThan(laneBoxes[index]!.left);
    expect(laneBoxes[index]!.top - label.bottom).toBeGreaterThan(2);
  });
  await page.screenshot({
    path: info.outputPath('tree-sparse-parallel-wires.png'),
    fullPage: true,
  });
});

test('rig controls add a searched effect after the native chain', async ({
  page,
  request,
}) => {
  await useClassicNavigation(page);
  const imported = await request.post('/api/v1/presets', {
    data: readFileSync(new URL('authored-current.t3kpreset', fixtures)),
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  expect(imported.ok()).toBe(true);
  const preset = await imported.json();
  const snapshot = 'b'.repeat(64);
  const revision = 'c'.repeat(64);
  const baseline = await (await request.get('/api/v1/audio')).json();
  const input = {
    endpoint: 'fixture',
    direction: 'capture',
    sample_rate: 48000,
    channels: 2,
    format: 's16',
    period_frames: 128,
    periods: 3,
  };
  await page.route('**/api/v1/audio', (route) =>
    route.fulfill({
      json: {
        ...baseline,
        phase: 'running',
        preset_name: preset.name,
        rig_snapshot:
          route.request().method() === 'POST'
            ? { sha256: snapshot, size_bytes: preset.size_bytes }
            : undefined,
        configured: {
          preset_id: preset.sha256,
          owned: false,
          stream: {
            input,
            output: { ...input, direction: 'playback' },
            input_map: [0, 1],
            output_map: [0, 1],
          },
        },
        slots: [{ target: 'slot-1', position: { lane: 0, index: 1 } }],
        controls: [
          {
            target: 'block:amp:enabled',
            label: 'Amp · enabled',
            display: 'On',
            value: 1,
            toggle: true,
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/plugins/lv2?*', (route) =>
    route.fulfill({ json: { sample_rate: 48000, plugins: canvasPlugins } }),
  );
  await page.route('**/api/v1/presets/rigs', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          json: {
            revision,
            manifest: JSON.parse(route.request().postDataJSON().manifest_json),
          },
        })
      : route.continue(),
  );
  await page.route('**/api/v1/audio/working-rig', (route) =>
    route.fulfill({ json: { ...baseline, phase: 'running' } }),
  );
  await page.goto('/#rig');
  const rig = page.getByRole('region', { name: 'Sounding rig' });
  // Add is on the chain bar, as on a mixed preset.
  await rig.getByRole('button', { name: /^Add a block/ }).click();
  await page.getByRole('button', { name: /^Effect/ }).click();
  await page.getByRole('searchbox', { name: 'Find an effect' }).fill('echo');
  await expect(page.getByRole('button', { name: 'Add Hall' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Echo', exact: true }).click();
  const publishing = page.waitForRequest(
    (req) =>
      req.method() === 'POST' &&
      new URL(req.url()).pathname === '/api/v1/presets/rigs',
  );
  const opening = page.waitForRequest('**/api/v1/audio/working-rig');
  await page.getByRole('button', { name: /^After the TONE3000 chain/ }).click();
  // It makes a new preset on another engine: the player confirms first.
  await expect(
    page.getByRole('dialog', { name: 'Play an unsaved Oxidal preset?' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Add and play' }).click();
  const command = (await publishing).postDataJSON();
  const manifest = JSON.parse(command.manifest_json);
  expect(command.working).toBe(true);
  expect(command.source).toEqual({ kind: 'original', id: preset.sha256 });
  expect(command.resources['preset-0']).toMatchObject({
    kind: 'working_native',
    preset: snapshot,
  });
  expect((await opening).postDataJSON()).toEqual({
    session: baseline.session,
    expected_revision: baseline.revision,
    revision,
  });
  const nodes = manifest.oxidal.graph.nodes;
  const native = nodes.find(
    (node: { kind: string }) => node.kind === 'tone3000',
  );
  const effect = nodes.find((node: { kind: string }) => node.kind === 'lv2');
  expect(manifest.oxidal.graph.edges).toContainEqual(
    expect.objectContaining({
      from: expect.objectContaining({ node: native.id }),
      to: expect.objectContaining({ node: effect.id }),
    }),
  );
});

test('mixed rig authoring splits inside scene lanes and asks before removing a path with effects', async ({
  page,
  request,
}, info) => {
  test.skip(
    info.project.name === 'chromium',
    'The wide screen opens routing from the block box (Routing…); the phone project covers this sheet.',
  );
  // Adding and splitting on a preset with two scenes; an echo sits after Lead's tone.
  const preset = {
    sha256: 'a'.repeat(64),
    name: 'Tone',
    size_bytes: 100,
  } as Preset;
  const tone = (id: string, name: string): NativeDraft => ({
    id,
    kind: 'native',
    name,
    preset,
    source: { kind: 'original', preset: preset.sha256 },
  });
  const scenes = sceneRig(
    'canvas',
    'Two scenes',
    [tone('clean', 'Clean'), tone('lead', 'Lead')],
    'prof',
  );
  const document = {
    revision: 'canvas-0',
    manifest: JSON.parse(scenes.manifest_json),
  };
  const manifest = JSON.parse(
    addSceneEffect(document as never, 'lead', canvasEffect('Echo'))
      .manifest_json,
  );
  const unit = await mockCanvasUnit(page, request, manifest, 'lead');
  await useClassicNavigation(page);
  await useTreeChain(page);
  await page.goto('/#rig');
  if (info.project.name === 'boox-air3c') await setDisplayMode(page, 'epaper');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  await rig
    .getByRole('button', { name: /^Echo(?: (?:time|lv2|Delay · Reverb))?$/i })
    .click();
  let routing = await openRouting(page, rig, 'Echo');
  await expect(routing).toContainText('Scene 2 · Lead');
  // No hidden routing actions: all four are shown; Split here works here.
  for (const name of ['Split here', 'Add path', 'Copy path', 'Remove path'])
    await expect(routing.getByRole('button', { name })).toBeVisible();
  await routing.getByRole('button', { name: 'Split here' }).click();
  await expect.poll(() => unit.published.length).toBe(1);
  await closeRouting(page, routing);
  expect(unit.route()).toMatchObject([
    { branches: [['clean'], ['lead', { branches: [['echo'], []] }]] },
  ]);
  expect(
    readScenes(
      unit.published[0]! as unknown as Parameters<typeof readScenes>[0],
    ),
  ).toMatchObject(manifest.extensions['urn:oxidal:scenes:1']);
  // The new empty path is never a dead end: it asks for an effect.
  await rig.getByRole('button', { name: /^Add effect to path 2/ }).click();
  await page.getByRole('button', { name: /^Effect\b/ }).click();
  const chooser = page.getByRole('dialog', { name: 'Add an effect' });
  await chooser.getByRole('button', { name: /^Add Hall/ }).click();
  await expect.poll(() => unit.published.length).toBe(2);
  const hall = expect.stringMatching(/^fx-/);
  expect(unit.route()).toMatchObject([
    {
      branches: [['clean'], ['lead', { branches: [['echo'], [hall]] }]],
    },
  ]);
  // removing a path with effects names the path and how many.
  await rig
    .getByRole('button', { name: /^Echo(?: (?:time|lv2|Delay · Reverb))?$/i })
    .click();
  routing = await openRouting(page, rig, 'Echo');
  await expect(routing).toContainText('Path 1 of 2');
  await routing.getByRole('button', { name: 'Remove path' }).click();
  const confirm = page.getByRole('dialog', { name: 'Remove Path 1' });
  await expect(confirm).toContainText('Remove Path 1 and its 1 effect?');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  expect(unit.published).toHaveLength(2);
  await routing.getByRole('button', { name: 'Remove path' }).click();
  await confirm.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect.poll(() => unit.published.length).toBe(3);
  expect(unit.route()).toMatchObject([
    { branches: [['clean'], ['lead', hall]] },
  ]);
  expect(
    await page.evaluate(
      () => window.document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath('rig-canvas-scene-lanes.png'),
    fullPage: true,
  });
});

test('mixed rig authoring builds a split and changes a level with buttons only on E-paper', async ({
  page,
  request,
}, info) => {
  test.skip(
    info.project.name === 'chromium',
    'The wide screen opens routing from the block box (Routing…); the phone project covers this sheet.',
  );
  // no drag and no sliders; the chain is a numbered list.
  const route: Route = [canvasEffect('Echo'), canvasEffect('Verb')];
  const unit = await mockCanvasUnit(
    page,
    request,
    JSON.parse(buildRoute('canvas', 'Plain', route, 'prof').manifest_json),
  );
  await useClassicNavigation(page);
  await useTreeChain(page);
  await page.goto('/#rig');
  await setDisplayMode(page, 'epaper');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  const list = rig.getByRole('list', { name: 'Chain as a list' });
  await expect(list).toBeVisible();
  await expect(rig.locator('[data-movable], [draggable="true"]')).toHaveCount(
    0,
  );
  await list.getByRole('button', { name: 'Echo', exact: true }).click();
  let routing = await openRouting(page, rig, 'Echo');
  await routing.getByRole('button', { name: 'Split here' }).click();
  await expect.poll(() => unit.published.length).toBe(1);
  await closeRouting(page, routing);
  expect(unit.route()).toMatchObject([{ branches: [['echo'], []] }, 'verb']);
  await expect(list).toContainText('Split, 2 paths');
  await expect(
    list.getByRole('button', { name: 'Add effect to path 2' }),
  ).toBeVisible();
  await list.getByRole('button', { name: 'Echo', exact: true }).click();
  routing = await openRouting(page, rig, 'Echo');
  await routing.getByRole('button', { name: 'Lower path 1 level' }).click();
  await expect
    .poll(() =>
      unit.writes.map((w) => [w.node.split('-').pop(), w.value.toFixed(3)]),
    )
    .toEqual([
      ['left', '0.891'],
      ['right', '0.891'],
    ]);
  await expect(routing).toContainText('-1.0 dB');
  await page.screenshot({
    path: info.outputPath('rig-canvas-epaper.png'),
    fullPage: true,
  });
});

test('removes an effect from Blue Hour without removing its scene routing', async ({
  page,
  request,
}) => {
  await useClassicNavigation(page);
  await useTreeChain(page);
  const recipe = allFactoryRecipes.find(({ name }) => name === 'Blue Hour')!;
  const plugins = JSON.parse(
    readFileSync(
      new URL('../src/fixtures/factory-lv2.json', import.meta.url),
      'utf8',
    ),
  ) as Lv2Plugin[];
  const capture: RigNativeSource = {
    preset: {
      sha256: 'a'.repeat(64),
      name: 'Capture',
      size_bytes: 100,
      framing: 'current',
      block_count: 1,
      embedded_bytes: 20,
      parameter_count: 1,
      playback_available: true,
    },
    source: { kind: 'original', preset: 'a'.repeat(64) },
  };
  const manifest = JSON.parse(
    buildFactoryRecipe(
      recipe,
      plugins,
      Object.fromEntries(factoryRoles(recipe).map((role) => [role, capture])),
      'prof',
    ).manifest_json,
  );
  const graph = manifest.oxidal.graph;
  const removed = graph.nodes.find(
    (n: { kind: string; audioInputs: number }) =>
      n.kind === 'lv2' && n.audioInputs === 1,
  );
  expect(removed).toBeDefined();
  const unit = await mockCanvasUnit(page, request, manifest, 'scene-1');
  await page.route('**/api/v1/presets/catalog', (route) => {
    const entry = (id: string, working: boolean) => ({
      kind: 'rig',
      id,
      name: manifest.name,
      source_name: manifest.name,
      origin: working ? 'mine' : 'oxidal_example',
      archived: false,
      superseded: working,
      in_set_list: false,
      ...(working ? { working_of: 'canvas-0' } : {}),
    });
    return route.fulfill({
      json: {
        revision: 'catalog-1',
        starter_offered: true,
        items: [
          entry('canvas-0', false),
          ...(unit.published.length ? [entry('canvas-1', true)] : []),
        ],
      },
    });
  });
  await page.goto('/#rig');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  const block = rig.locator(`[data-node="${removed.id}"] button`).first();
  await block.press('Enter');
  await page.getByRole('button', { name: 'Routing…', exact: true }).click();
  const routing = page.getByRole('dialog', { name: /: routing$/ });
  await routing.getByRole('button', { name: /^Remove / }).click();
  await page
    .getByRole('dialog', { name: /^Remove / })
    .getByRole('button', { name: 'Remove', exact: true })
    .click();
  await expect.poll(() => unit.published.length).toBe(1);
  const saved = unit.published[0]!;
  expect(saved.oxidal.graph.nodes.some(({ id }) => id === removed.id)).toBe(
    false,
  );
  expect(
    saved.oxidal.graph.nodes.filter(({ kind }) => kind === 'gain'),
  ).toEqual(
    graph.nodes.filter(({ kind }: { kind: string }) => kind === 'gain'),
  );
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /Unsaved changes to .*Blue Hour/ }),
  ).toHaveCount(1);
});

for (const finish of ['Save a copy', 'Discard changes'] as const)
  test(`an added effect on an Oxidal sound plays as an unsaved copy until ${finish}`, async ({
    page,
    request,
  }) => {
    await useClassicNavigation(page);
    await useTreeChain(page);
    const manifest = JSON.parse(
      buildRoute(
        'canvas',
        'Plain',
        [canvasEffect('Echo'), canvasEffect('Verb')],
        'prof',
      ).manifest_json,
    );
    manifest.extensions['urn:oxidal:authoring'] = {
      ...(manifest.extensions['urn:oxidal:authoring'] ?? {}),
      origin: 'oxidal_example',
    };
    const unit = await mockCanvasUnit(page, request, manifest);
    const bodies: Record<string, unknown>[] = [];
    await page.route(/\/api\/v1\/presets\/rigs(\?.*)?$/, async (route) => {
      if (route.request().method() === 'POST') {
        bodies.push(route.request().postDataJSON());
        await route.fallback();
        return;
      }
      await route.fulfill({
        json: {
          native_profile: 'prof',
          next: null,
          presets: [
            {
              id: manifest.id,
              revision: 'canvas-0',
              name: 'Plain',
              origin: 'oxidal_example',
              topology: 'serial',
              native_instances: 0,
              lv2_instances: 2,
            },
          ],
        },
      });
    });
    // The device's catalog: the edit's copy is a working copy until kept.
    let kept: Record<string, unknown> | null = null;
    const row = (id: string, origin: string, extra = {}) => ({
      kind: 'rig',
      id,
      name: 'Plain',
      source_name: 'Plain',
      origin,
      archived: false,
      superseded: false,
      in_set_list: false,
      ...extra,
    });
    await page.route('**/api/v1/presets/catalog', async (route) => {
      if (route.request().method() === 'POST')
        kept = route.request().postDataJSON();
      const copy = `canvas-${unit.published.length}`;
      await route.fulfill({
        json: {
          revision: 'catalog-1',
          starter_offered: true,
          items: [
            row('canvas-0', 'oxidal_example'),
            ...(unit.published.length
              ? [
                  kept
                    ? row(copy, 'mine', { name: 'My plain', in_set_list: true })
                    : row(copy, 'mine', {
                        superseded: true,
                        working_of: 'canvas-0',
                      }),
                ]
              : []),
          ],
        },
      });
    });
    await page.goto('/#rig');
    const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
    const insertion = rig.getByRole('button', {
      name: 'Add or split at position 1',
    });
    await expect(insertion).toBeVisible();
    const workspace = rig.locator('[data-slot="chain-workspace"]');
    const before = (await workspace.boundingBox())!;
    await insertion.click();
    await page.getByRole('button', { name: /^Effect Pitch/ }).click();
    await page.getByRole('button', { name: /^Add Hall/ }).click();
    await expect.poll(() => unit.published.length).toBe(1);
    // The edit plays at once as a working copy of the Oxidal sound.
    expect(bodies[0]).toMatchObject({
      working: true,
      source: { kind: 'rig', id: 'canvas-0' },
    });
    expect(unit.route()).toEqual([
      expect.stringMatching(/^fx-/),
      'echo',
      'verb',
    ]);
    await expect(
      rig.getByRole('button', { name: /^Hall(?: |$)/i }),
    ).toBeVisible();
    const notice = page
      .getByRole('status')
      .filter({ hasText: 'Unsaved changes to Plain' });
    await expect(notice).toHaveClass(/sr-only/);
    await expect
      .poll(async () => {
        const after = (await workspace.boundingBox())!;
        return { y: after.y, height: after.height };
      })
      .toEqual({ y: before.y, height: before.height });
    const picker = page.getByRole('button', { name: /^Playing preset: Plain/ });
    await picker.click();
    const presets = page.getByRole('dialog', { name: 'Choose a preset' });
    await expect(presets).toBeVisible();
    await presets
      .getByRole('searchbox', { name: 'Find a preset' })
      .fill('Plain');
    await presets.locator('[data-preset="scenes:canvas-0"]').click();
    const switchReview = page.getByRole('dialog', {
      name: 'Discard unsaved changes?',
    });
    await switchReview.getByRole('button', { name: 'Keep editing' }).click();
    await expect(notice).toHaveCount(1);
    expect(unit.route()).toEqual([
      expect.stringMatching(/^fx-/),
      'echo',
      'verb',
    ]);
    if (finish === 'Discard changes') {
      let removed: unknown;
      await page.route('**/api/v1/presets/removal**', async (route) => {
        if (route.request().method() === 'POST') {
          removed = route.request().postDataJSON();
          return route.fulfill({
            json: {
              cleanup_pending: false,
              deleted: { kind: 'rig', id: 'canvas-1' },
              model_files_deleted: 0,
            },
          });
        }
        return route.fulfill({
          json: {
            entry: row('canvas-1', 'mine'),
            blocked: null,
            embedded_bytes: 0,
            preset_bytes: 128,
            remembered_bytes: 0,
            remembered_files: 0,
            models: [],
            token: 'discard-copy',
          },
        });
      });
      const bar = rig.getByRole('toolbar', { name: 'Chain tools' });
      await bar.getByRole('button', { name: 'Hide panel' }).click();
      await bar.getByRole('button', { name: 'Changes' }).click();
      await page.getByRole('button', { name: 'Discard all changes…' }).click();
      const confirm = page.getByRole('dialog', { name: 'Discard changes?' });
      await expect(confirm).toBeVisible();
      await confirm
        .getByRole('button', { name: 'Discard edits and reload' })
        .click();
      await expect
        .poll(() => removed)
        .toMatchObject({
          entry_kind: 'rig',
          id: 'canvas-1',
          expected_preview: 'discard-copy',
          delete_models: false,
        });
      await expect(notice).toHaveCount(0);
      expect(unit.route()).toEqual(['echo', 'verb']);
      return;
    }
    await rig
      .getByRole('toolbar', { name: 'Chain tools' })
      .getByRole('button', { name: 'Save', exact: true })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Save a copy' });
    const name = dialog.getByRole('textbox', { name: 'Preset name' });
    await expect(name).toHaveValue('Plain copy');
    await name.fill('My plain');
    await dialog.getByRole('button', { name: 'Save a copy' }).click();
    await expect
      .poll(() => kept)
      .toMatchObject({
        entry_kind: 'rig',
        id: 'canvas-1',
        action: { kind: 'keep', name: 'My plain' },
      });
    await expect(dialog).toHaveCount(0);
    await expect(notice).toHaveCount(0);
  });

test('mixed rig authoring moves blocks across paths by keys, buttons and drag', async ({
  page,
  request,
}, info) => {
  test.skip(
    info.project.name === 'chromium',
    'The wide screen opens routing from the block box (Routing…); the phone project covers this sheet.',
  );
  const route: Route = [
    {
      kind: 'split',
      split: 'split',
      merge: 'merge',
      gains: [1, 1],
      branches: [[canvasEffect('Echo')], [canvasEffect('Hall')]],
    },
    canvasEffect('Verb'),
  ];
  const unit = await mockCanvasUnit(
    page,
    request,
    JSON.parse(buildRoute('canvas', 'Two paths', route, 'prof').manifest_json),
  );
  await useClassicNavigation(page);
  await useTreeChain(page);
  await page.goto('/#rig');
  if (info.project.name === 'boox-air3c') await setDisplayMode(page, 'epaper');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  const epaper = info.project.name === 'boox-air3c';
  // Keyboard: Alt+Down moves the focused block to the path below.
  if (!epaper) {
    await rig
      .getByRole('button', { name: /^Echo(?: (?:time|lv2|Delay · Reverb))?$/i })
      .focus();
    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(() => unit.published.length).toBe(1);
    expect(unit.route()).toMatchObject([
      { branches: [[], ['echo', 'hall']] },
      'verb',
    ]);
  }
  // Buttons: the same moves without a pointer or keys (and on E-paper).
  await rig
    .getByRole('button', { name: /^Verb(?: (?:time|lv2|Effect))?$/i })
    .click();
  let routing = await openRouting(page, rig, 'Verb');
  await page
    .getByRole('group', { name: 'Arrange' })
    .getByRole('button', { name: 'Move Verb left', exact: true })
    .click();
  await expect.poll(() => unit.published.length).toBe(epaper ? 1 : 2);
  await closeRouting(page, routing);
  // Move left from after a split lands at the end of its first path.
  expect(unit.route()).toMatchObject([
    {
      branches: epaper
        ? [['echo', 'verb'], ['hall']]
        : [['verb'], ['echo', 'hall']],
    },
  ]);
  await rig
    .getByRole('button', { name: /^Verb(?: (?:time|lv2|Effect))?$/i })
    .click();
  routing = await openRouting(page, rig, 'Verb');
  await page
    .getByRole('group', { name: 'Arrange' })
    .getByRole('button', { name: 'Move Verb to the path below', exact: true })
    .click();
  await expect.poll(() => unit.published.length).toBe(epaper ? 2 : 3);
  await closeRouting(page, routing);
  expect(JSON.stringify(unit.route())).toContain('verb');
  // Drag: a mouse drops a block on the gap nearest the pointer.
  if (info.project.name === 'chromium') {
    const verb = rig.getByRole('button', {
      name: /^Verb(?: (?:time|lv2|Effect))?$/i,
    });
    const first = rig.getByRole('button', {
      name: 'Add or split at position 1',
    });
    await expect(verb).toBeEnabled();
    await verb.scrollIntoViewIfNeeded();
    const from = (await verb.boundingBox())!;
    const to = (await first.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x - 20, from.y, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
      steps: 8,
    });
    await page.mouse.up();
    await expect.poll(() => unit.published.length).toBe(4);
    expect(unit.route()![0]).toBe('verb');
  }
});

test('unfolded Rig keeps its signal chain, output controls and block panel inside the editor', async ({
  page,
  request,
}, info) => {
  test.skip(
    info.project.name === 'chromium',
    'The wide screen opens routing from the block box (Routing…); the phone project covers this sheet.',
  );
  await useTreeChain(page);
  test.skip(
    info.project.name !== 'chromium',
    'Checks three Fold viewport widths',
  );
  const route: Route = ['Echo', 'Hall', 'Verb', 'Echo', 'Hall', 'Verb'].map(
    (name, i) => ({ ...canvasEffect(name), id: `effect-${i}` }),
  );
  await mockCanvasUnit(
    page,
    request,
    JSON.parse(
      buildRoute('canvas', 'Six effects', route, 'prof').manifest_json,
    ),
  );
  const check = async (rig: Locator, chain: Locator, native = false) => {
    await expect(chain).toBeVisible();
    const tile = chain.locator('[data-slot=chain-block]').first();
    await tile.click();
    const panel = rig.getByRole('region', {
      name: native ? 'Native block 1 controls' : 'Block controls',
      exact: true,
    });
    await expect(panel).toBeVisible();
    for (const [width, height] of [
      [690, 829],
      [882, 1104],
      [1104, 882],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(async () => {
          const parent = await rig.boundingBox();
          if (!parent) return ['Missing editor'];
          const children = [
            chain,
            ...(!native
              ? [
                  panel,
                  panel.getByRole('button', { name: 'Close block panel' }),
                ]
              : width >= 768
                ? [panel]
                : []),
            rig.getByRole('button', { name: 'Mono', exact: true }),
            rig.getByRole('slider', { name: 'Level', exact: true }),
          ];
          const failures = [];
          for (const child of children) {
            const bounds = await child.boundingBox();
            if (
              !bounds ||
              bounds.x < parent.x - 1 ||
              bounds.x + bounds.width > parent.x + parent.width + 1
            )
              failures.push(
                (await child.getAttribute('aria-label')) ?? 'Rig control',
              );
          }
          return failures;
        })
        .toEqual([]);
    }
  };
  await page.goto('/#rig');
  const mixed = page.getByRole('region', { name: 'Sounding mixed rig' });
  await check(mixed, mixed.locator('.route-canvas'));
  const native = await (await request.get('/api/v1/audio')).json();
  const stopped = await (await request.get('/api/v1/rig-audio')).json();
  await page.route('**/api/v1/rig-audio', (r) =>
    r.fulfill({
      json: {
        ...stopped,
        phase: 'stopped',
        control: null,
        configured: null,
        device_owned: false,
      },
    }),
  );
  await page.route('**/api/v1/audio', (r) =>
    r.fulfill({
      json: {
        ...native,
        phase: 'running',
        device_owned: true,
        preset_name: 'Six native blocks',
        controls: route.map((_, i) => ({
          target: `block:native-${i}:enabled`,
          label: `Native block ${i + 1} · enabled`,
          display: 'On',
          value: 1,
          toggle: true,
        })),
      },
    }),
  );
  await page.reload();
  const sounding = page.getByRole('region', {
    name: 'Sounding rig',
    exact: true,
  });
  await check(sounding, sounding.locator('.native-signal-route'), true);
});

test('wide screen: the block box opens routing and every control from its own buttons', async ({
  page,
  request,
}, info) => {
  await useClassicNavigation(page);
  test.skip(
    info.project.name !== 'chromium',
    'Wide screens only; the phone project uses the block sheet.',
  );
  const preset = {
    sha256: 'a'.repeat(64),
    name: 'Tone',
    size_bytes: 100,
  } as Preset;
  const tone = (id: string, name: string): NativeDraft => ({
    id,
    kind: 'native',
    name,
    preset,
    source: { kind: 'original', preset: preset.sha256 },
  });
  const scenes = sceneRig(
    'canvas',
    'Two scenes',
    [tone('clean', 'Clean'), tone('lead', 'Lead')],
    'prof',
  );
  const document = {
    revision: 'canvas-0',
    manifest: JSON.parse(scenes.manifest_json),
  };
  const manifest = JSON.parse(
    addSceneEffect(document as never, 'lead', canvasEffect('Echo'))
      .manifest_json,
  );
  const unit = await mockCanvasUnit(page, request, manifest, 'lead');
  await page.goto('/#rig');
  const rig = page.getByRole('region', { name: 'Sounding mixed rig' });
  await rig
    .getByRole('button', { name: /^Echo(?: (?:time|lv2|Delay · Reverb))?$/i })
    .click();
  const box = rig.getByRole('region', { name: /Echo controls$/ });
  await expect(box.getByText('Block on')).toBeVisible();
  await box.getByRole('button', { name: 'Routing…' }).click();
  const routing = page.getByRole('dialog', { name: /routing$/ });
  await expect(
    routing.getByRole('button', { name: 'Split here' }),
  ).toBeVisible();
  await routing.getByRole('button', { name: 'Split here' }).click();
  await expect.poll(() => unit.published.length).toBe(1);
  await page.keyboard.press('Escape');
  // On a wide screen every control opens in the block card, not a sheet.
  await box.getByRole('button', { name: /^All controls/ }).click();
  const every = page.getByRole('region', { name: 'Echo: every control' });
  await expect(every).toBeVisible();
  await box.getByRole('button', { name: 'Fewer controls' }).click();
  await expect(every).toBeHidden();
});

test('device portrait: the Rig map ends at the bars and full screen has a way out', async ({
  page,
  request,
}, info) => {
  const epaper = info.project.name === 'boox-air3c';
  await page.addInitScript((mode) => {
    localStorage.setItem('oxidal.rig.layout', JSON.stringify('focus'));
    localStorage.setItem('oxidal.rig.chain-view.2', JSON.stringify('map'));
    if (mode) localStorage.setItem('oxidal.display', mode);
  }, epaper && 'epaper');
  const tone = (id: string, name: string): NativeDraft => ({
    id,
    kind: 'native',
    name,
    preset: { sha256: 'a'.repeat(64), name: 'Tone', size_bytes: 100 } as Preset,
    source: { kind: 'original', preset: 'a'.repeat(64) },
  });
  const scenes = sceneRig(
    'canvas',
    'Two scenes',
    [tone('clean', 'Clean'), tone('lead', 'Lead')],
    'prof',
  );
  await mockCanvasUnit(
    page,
    request,
    JSON.parse(
      addSceneEffect(
        {
          revision: 'canvas-0',
          manifest: JSON.parse(scenes.manifest_json),
        } as never,
        'lead',
        canvasEffect('Echo'),
      ).manifest_json,
    ),
    'lead',
  );
  await page.goto('/#rig');
  const map = page.locator('[data-slot="chain-canvas"]');
  const block = map.locator('[data-block]').first();
  await expect(block).toBeVisible();
  if (epaper) {
    // Zoomed out, an edge thinner than a pixel breaks up into grey dots.
    await page.getByRole('button', { name: /^Fit rig/ }).click();
    const edge = () =>
      block
        .locator('button')
        .first()
        .evaluate((el: HTMLElement) => {
          const zoom = el.getBoundingClientRect().width / el.offsetWidth;
          return parseFloat(getComputedStyle(el).borderTopWidth) * zoom;
        });
    await expect.poll(edge).toBeGreaterThan(1.3);
    await expect.poll(edge).toBeLessThan(2);
  }
  const readings = page.getByRole('group', { name: 'Signal and processing' });
  const phone = await readings.isVisible();
  if (phone || epaper) {
    // Pan the chain up until a block lies behind the bar.
    const bar = phone ? readings : page.locator('header').first();
    const edge = (await bar.boundingBox())!;
    const at = (await block.boundingBox())!;
    const up = at.y + at.height / 2 - (edge.y + edge.height / 2);
    const ground = { x: 6, y: edge.y + edge.height + 200 };
    await page.mouse.move(ground.x, ground.y);
    await page.mouse.down();
    await page.mouse.move(ground.x, ground.y - up / 2, { steps: 4 });
    await page.mouse.move(ground.x, ground.y - up, { steps: 4 });
    await page.mouse.up();
    const moved = (await block.boundingBox())!;
    expect(Math.abs(moved.y - (at.y - up))).toBeLessThan(4);
    const ends = await map
      .locator('[data-slot="canvas-drawing"]')
      .evaluate(
        (el) =>
          el.getBoundingClientRect().top +
          parseFloat(getComputedStyle(el).clipPath.replace('inset(', '')),
      );
    expect(Math.abs(ends - (edge.y + edge.height))).toBeLessThan(6);
  }
  if (!(await page.evaluate(() => document.fullscreenEnabled))) return;
  await page.evaluate(() => {
    window.addEventListener(
      'pointerdown',
      () => void document.documentElement.requestFullscreen(),
      { once: true },
    );
  });
  const size = page.viewportSize()!;
  await page.mouse.click(6, size.height / 2);
  const leave = page.getByRole('button', { name: 'Exit full screen' });
  await expect(leave.first()).toBeVisible();
  await leave.first().click();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(false);
});

/**
 * Buttons that sit on one line share one height, nothing runs off the screen
 * and no page is wider than the screen, on every main screen. Chain blocks and
 * their small add buttons are drawings, not button rows, and are left out.
 */
test('every main screen keeps buttons on a line the same height and on screen', async ({
  page,
  request,
}, info) => {
  await useClassicNavigation(page);
  test.skip(info.project.name === 'boox-air3c', 'E-paper has its own sizes.');
  const preset = {
    sha256: 'a'.repeat(64),
    name: 'Tone',
    size_bytes: 100,
  } as Preset;
  const tone = (id: string, name: string): NativeDraft => ({
    id,
    kind: 'native',
    name,
    preset,
    source: { kind: 'original', preset: preset.sha256 },
  });
  const scenes = sceneRig(
    'canvas',
    'Two scenes',
    [tone('clean', 'Clean'), tone('lead', 'Lead')],
    'prof',
  );
  const opened = {
    revision: 'canvas-0',
    manifest: JSON.parse(scenes.manifest_json),
  };
  await mockCanvasUnit(
    page,
    request,
    JSON.parse(
      addSceneEffect(opened as never, 'lead', canvasEffect('Echo'))
        .manifest_json,
    ),
    'lead',
  );
  const faults = async () =>
    page.evaluate(() => {
      const found: string[] = [];
      const name = (el: Element) =>
        (el.getAttribute('aria-label') || el.textContent || '')
          .trim()
          .replace(/\s+/g, ' ')
          .slice(0, 30);
      // A segmented switch is one control at its outline's height; its
      // segments sit inside it. On a touch screen each segment is itself a
      // 44 px target, so the switch lines up by its segments, not its frame.
      const all = Array.from(
        document.querySelectorAll(
          'button:not([data-slot=segment]), [role=combobox], a[data-slot=button], select, [data-slot=segmented]',
        ),
      )
        .filter(
          (el) =>
            !el.closest(
              // A library row's whole-row button is the row itself, not a
              // button in a row of buttons.
              '[role=application], [aria-label="Signal chain"], [aria-label="Scene lanes"], .route-path, [aria-hidden=true], [data-slot=library-row] > button',
            ),
        )
        .map((el) => {
          const r = el.getBoundingClientRect();
          const touch =
            matchMedia('(pointer: coarse)').matches || innerWidth <= 600;
          const segment =
            touch && el.matches('[data-slot=segmented]')
              ? el.querySelector('[data-slot=segment]')?.getBoundingClientRect()
              : undefined;
          return {
            el,
            r: segment
              ? new DOMRect(r.x, segment.y, r.width, segment.height)
              : r,
          };
        })
        .filter(({ r }) => r.width > 0 && r.height > 0)
        // A button drawn inside another (a tab's own ⋯ menu) is part of it.
        .filter(
          (b, _, list) =>
            !list.some(
              (o) =>
                o !== b &&
                o.r.left <= b.r.left &&
                o.r.right >= b.r.right &&
                o.r.top <= b.r.top &&
                o.r.bottom >= b.r.bottom,
            ),
        );
      for (const { el, r } of all)
        if (r.right > innerWidth + 1 || r.left < -1) {
          // A row moved sideways by a finger may run past the edge.
          let row = el.parentElement;
          while (
            row &&
            (getComputedStyle(row).overflowX !== 'auto' ||
              row.scrollWidth <= row.clientWidth)
          )
            row = row.parentElement;
          if (!row) found.push(`off screen: ${name(el)}`);
        }
      if (document.documentElement.scrollWidth > innerWidth)
        found.push(`page wider than the screen`);
      const lines: (typeof all)[] = [];
      for (const b of all) {
        const mid = b.r.top + b.r.height / 2;
        const line = lines.find(
          (l) => Math.abs(l[0]!.r.top + l[0]!.r.height / 2 - mid) < 4,
        );
        if (line) line.push(b);
        else lines.push([b]);
      }
      for (const line of lines) {
        line.sort((a, b) => a.r.left - b.r.left);
        let run = [line[0]!];
        const flush = () => {
          const heights = run.map((b) => Math.round(b.r.height));
          if (run.length > 1 && Math.max(...heights) - Math.min(...heights) > 2)
            found.push(
              run.map((b, i) => `${name(b.el)}=${heights[i]}`).join(' | '),
            );
        };
        for (const b of line.slice(1)) {
          const last = run[run.length - 1]!;
          if (b.r.left - last.r.right <= 24 && b.r.left >= last.r.right - 1)
            run.push(b);
          else {
            flush();
            run = [b];
          }
        }
        flush();
      }
      return found;
    });
  // OXIDAL_E2E_SCREENSHOTS=<folder> keeps a picture of each screen checked.
  const pictures = process.env.OXIDAL_E2E_SCREENSHOTS;
  const check = async (screen: string) => {
    await page.waitForTimeout(800);
    if (pictures)
      await page.screenshot({
        path: `${pictures}/${info.project.name}-${screen.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}.png`,
      });
    expect(await faults(), screen).toEqual([]);
  };
  await page.goto('/#rig');
  await check('Rig');
  // The capsule opened: its pages, search, the device health, Tuner, Save and More.
  await openCapsule(page);
  await check('Rig, capsule opened');
  await page.mouse.move(5, 500);
  // The chain bar under the chain, and (wider than a phone) the edge lanes.
  const bar = page.getByRole('toolbar', { name: 'Chain tools', exact: true });
  await expect(bar).toBeVisible();
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  if (!phone)
    await expect(page.locator('[data-slot=edge-lanes]')).toBeVisible();
  await bar.getByRole('button', { name: 'Hide panel' }).click();
  await check('Rig, panel hidden');
  await bar.getByRole('button', { name: /^Show panel/ }).click();
  // The dock: Player and Sheet together (a phone's one bottom sheet).
  await openTool(page, 'Player');
  if (!phone) await openTool(page, 'Sheet');
  await page.mouse.move(5, 500);
  await check('Rig, dock open');
  if (phone) await page.keyboard.press('Escape');
  else {
    // Close them again, so the screens after start as before.
    await openTool(page, 'Player');
    await openTool(page, 'Sheet');
  }
  await page.mouse.move(5, 500);
  await page.getByRole('button', { name: 'Perform view', exact: true }).click();
  await check('Perform');
  for (const route of [
    '#guitars',
    '#levels',
    '#library',
    '#settings/essentials/setup',
    '#settings/audio',
    '#settings/network',
    '#settings/midi',
    '#settings/display',
    '#settings/device',
    '#settings/maintenance',
    '#settings/about',
  ]) {
    await page.goto(`/${route}`);
    await check(route);
  }
});

test('rig telemetry explains processing and offers level matching without changing gain on hover', async ({
  page,
  request,
}, info) => {
  test.skip(
    info.project.name !== 'chromium',
    'Side labels require a desktop canvas.',
  );
  await page.setViewportSize({ width: 1600, height: 1000 });
  const preset = {
    sha256: 'a'.repeat(64),
    name: 'Tone',
    size_bytes: 100,
  } as Preset;
  const tone = (id: string): NativeDraft => ({
    id,
    kind: 'native',
    name: id,
    preset,
    source: { kind: 'original', preset: preset.sha256 },
  });
  const doc = JSON.parse(
    sceneRig('canvas', 'Personal', [tone('clean'), tone('lead')], 'prof')
      .manifest_json,
  );
  doc.extensions['urn:oxidal:authoring'].draft = false;
  await mockCanvasUnit(page, request, doc, 'clean');
  let sequence = 0;
  const channel = { peak_dbfs: -12, rms_dbfs: -18, clips: 0 };
  const baseline = await (await request.get('/api/v1/monitor')).json();
  const writes: unknown[] = [];
  await page.route('**/api/v1/monitor', (route) =>
    route.fulfill({
      json: {
        ...baseline,
        sequence: ++sequence,
        source: 'Mixed rig',
        rig_phase: 'running',
        preset: { kind: 'rig', id: 'canvas-0' },
        scene_id: 'clean',
        scene_name: 'clean',
        rig_level: {
          lufs: -19.5,
          offset_db: 0,
          modified: false,
          pending: false,
          target: -25,
        },
        audio_age_ms: 50,
        xruns: 0,
        audio: {
          frames: sequence * 48000,
          audio_cpu: 0,
          input: [channel, channel],
          output: [channel, channel],
          process_us_p50: 300,
          process_us_p95: 450,
          process_us_max: 620,
          deadline_us: 2666.67,
          invalid_samples: 0,
        },
      },
    }),
  );
  await page.route('**/api/v1/calibration', (route) => {
    if (route.request().method() === 'POST')
      writes.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        target_lufs: -25,
        entries: [],
        progress: {
          running: false,
          done: 1,
          total: 1,
          measured: 1,
          current: null,
          failed: [],
          error: null,
        },
      },
    });
  });
  const previews: unknown[] = [];
  await page.route('**/api/v1/calibration/preview', (route) => {
    previews.push(route.request().postDataJSON());
    return route.fulfill({ json: -19.5 });
  });
  await page.goto('/#rig');
  const dsp = page
    .locator('[data-side]')
    .getByRole('button', { name: /^DSP / });
  await dsp.hover();
  await expect(page.getByRole('tooltip')).toContainText('audio buffer');
  await page.keyboard.press('Escape');
  const badge = page
    .locator('[data-side=right]')
    .getByRole('button', { name: /Rig level.*5\.5 dB/ });
  await badge.click();
  const panel = page.getByRole('dialog', { name: 'Rig level' });
  await expect(panel).toContainText('above');
  await panel.getByRole('button', { name: 'Re-measure' }).click();
  await expect(panel.getByRole('status')).toContainText('5.5 dB above target');
  expect(previews).toEqual([
    { session: 'canvas', revision: 1, source_revision: 'canvas-0' },
  ]);
  expect(writes).toHaveLength(0);
  await panel.getByRole('button', { name: 'Even out this preset' }).click();
  await expect
    .poll(() => writes)
    .toEqual([{ action: { run_preset: { kind: 'rig', id: 'canvas-0' } } }]);
});

test('rig telemetry switches output modes and reads back the saved master after reload', async ({
  page,
  request,
}, info) => {
  test.skip(
    info.project.name !== 'chromium',
    'Side labels require a desktop canvas.',
  );
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockCanvasUnit(
    page,
    request,
    JSON.parse(
      buildRoute('canvas', 'Output channels', [canvasEffect('Echo')], 'prof')
        .manifest_json,
    ),
  );
  const baseline = await (await request.get('/api/v1/monitor')).json();
  const levels = async () => (await request.get('/api/v1/levels')).json();
  const before = await levels();
  const probe = {
    endpoint: 'default',
    sample_rate: 48000,
    channels: 2,
    format: 's16',
    period_frames: 128,
    periods: 3,
  };
  const channel = { peak_dbfs: -95, rms_dbfs: -95, clips: 0 };
  let outputMap = [0, 1];
  let sequence = 0;
  // Supply only the simulated worker. Persist and re-read mode through the daemon.
  await page.route('**/api/v1/monitor', async (route) => {
    const current = await levels();
    await route.fulfill({
      json: {
        ...baseline,
        sequence: ++sequence,
        source: 'Mixed rig',
        rig_phase: 'running',
        preset: { kind: 'rig', id: 'canvas-0' },
        audio_age_ms: 40,
        xruns: 0,
        stream: {
          input: { ...probe, direction: 'capture' },
          output: { ...probe, direction: 'playback' },
          input_map: [0, 1],
          output_map: outputMap,
        },
        audio: {
          frames: sequence * 48000,
          input: [channel, channel],
          output: [channel, channel],
          process_us_p50: 300,
          process_us_p95: 450,
          process_us_max: 620,
          deadline_us: 2666.67,
          invalid_samples: 0,
          monitoring: {
            hear_yourself: true,
            test_tone_active: false,
            tuner_enabled: false,
            levels: current,
          },
        },
      },
    });
  });
  const mode = (name: string) =>
    page
      .locator('[data-side=right]')
      .getByRole('button', { name: 'Output mode ' + name, exact: true });
  const picker = page.getByRole('dialog', { name: 'Output mode' });
  const mono = picker.getByRole('button', { name: 'Mono', exact: true });
  const stereo = picker.getByRole('button', { name: 'Stereo', exact: true });
  try {
    expect(
      (
        await request.post('/api/v1/levels', {
          data: { ...before, mono: false },
        })
      ).ok(),
    ).toBe(true);
    await page.goto('/#rig');
    await mode('Stereo').click();
    await mono.click();
    await expect(mode('Summed mono')).toBeVisible();
    expect(await levels()).toEqual({ ...before, mono: true });
    await page.reload();
    await mode('Summed mono').click();
    await expect(mono).toHaveAttribute('aria-pressed', 'true');
    await stereo.click();
    await expect(mode('Stereo')).toBeVisible();
    expect(await levels()).toEqual({ ...before, mono: false });
    await page.keyboard.press('Escape');
    outputMap = [0, 0];
    await mode('Mono').click();
    await expect(stereo).toBeDisabled();
    await expect(picker).toContainText('one output channel');
  } finally {
    await page.unroute('**/api/v1/monitor');
    expect((await request.post('/api/v1/levels', { data: before })).ok()).toBe(
      true,
    );
    expect(await levels()).toEqual(before);
  }
});
