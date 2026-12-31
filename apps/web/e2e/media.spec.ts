// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from '@playwright/test';

import {
  expectWorkspaceSection,
  goTo,
  openTool,
  setDisplayMode,
  useClassicNavigation,
} from './display';

/**
 * Sprint 09 backing player against the real daemon (its own temporary media
 * store): import through chunked upload, the mini-player on every page, the
 * full player, rename and delete, and refusals. States the test device cannot
 * reach without audio (Playing) use a mocked player stream.
 */
const fixture =
  '../../crates/oxidal-api/tests/fixtures/media/tone-44k-mono-vbr.mp3';
const title = 'tone-44k-mono-vbr';

async function expectBottomPlayerClear(page: Page) {
  const chrome = page.locator('[data-slot=app-bottom]');
  // A phone's mini player; wider screens show the track in the capsule.
  const player = chrome.locator('[data-slot=mini-player]');
  if (!(await player.isVisible())) return;
  await expect
    .poll(async () =>
      chrome.evaluate((element) => {
        const content = document.querySelector('[data-slot=app-content]');
        return content
          ? Number.parseFloat(getComputedStyle(content).paddingBottom) -
              element.getBoundingClientRect().height
          : -1;
      }),
    )
    .toBeGreaterThanOrEqual(0);
  const area = (await chrome.boundingBox())!;
  const viewport = page.viewportSize()!;
  const viewportDetails = await page.evaluate(
    (width) => ({
      innerWidth,
      innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      over: [...document.querySelectorAll('body *')]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 0 && box.right > width + 1;
        })
        .slice(0, 12)
        .map((element) => ({
          tag: element.tagName,
          slot: element.getAttribute('data-slot'),
          class: element.className,
          right: element.getBoundingClientRect().right,
        })),
    }),
    viewport.width,
  );
  expect(area.y + area.height, JSON.stringify(viewportDetails)).toBeCloseTo(
    viewport.height,
    0,
  );
  const navigation = chrome.getByRole('navigation', {
    name: 'Instrument navigation',
  });
  if (await navigation.isVisible()) {
    // Read both edges in one frame while the responsive navigation settles.
    const overlap = await navigation.evaluate((nav) => {
      const player = nav.parentElement!.querySelector(
        '[data-slot="mini-player"]',
      )!;
      return (
        player.getBoundingClientRect().bottom - nav.getBoundingClientRect().top
      );
    });
    expect(overlap).toBeLessThanOrEqual(0.5);
    const rig = navigation.getByRole('button', { name: 'Rig', exact: true });
    expect(
      await rig.evaluate((button) => {
        const box = button.getBoundingClientRect();
        return button.contains(
          document.elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          ),
        );
      }),
    ).toBe(true);
  }
}

type Snapshot = {
  state: string;
  track: { id: string } | null;
  order: string[];
};

async function resetMedia(request: APIRequestContext) {
  await request.post('/api/v1/protect', { data: { on: false } });
  const player = (await (
    await request.get('/api/v1/player')
  ).json()) as Snapshot;
  if (player.track)
    await request.post('/api/v1/player/commands', {
      data: {
        requestId: `reset-${Date.now()}`,
        origin: 'api',
        command: { kind: 'stop' },
      },
    });
  const media = (await (await request.get('/api/v1/media')).json()) as {
    assets: { id: string }[];
  };
  for (const asset of media.assets)
    expect(
      (await request.delete(`/api/v1/media/assets/${asset.id}`)).status(),
    ).toBe(204);
}

async function importFixture(page: Page) {
  await page.goto('/#library/backing');
  await expectWorkspaceSection(page, 'Library', 'Backing tracks');
  await page.getByLabel('Choose WAV or MP3 files').setInputFiles(fixture);
  const list = page.getByRole('region', { name: 'Backing tracks' });
  await expect(
    list.getByRole('button', { name: `Play ${title}`, exact: true }),
  ).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('region', { name: 'Importing' })).toHaveCount(0);
  return list;
}

/** Opens a track's details in the shared Library list and runs one of its actions. */
async function trackAction(page: Page, name: string, action: string) {
  await page
    .getByRole('region', { name: 'Backing tracks' })
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .first()
    .click();
  await page.getByRole('button', { name: action, exact: true }).click();
}

/** The track now playing: the phone's mini player, or the capsule's now-playing part. */
const nowPlaying = (page: Page) =>
  page
    .locator(
      '[data-slot="mini-player"], [data-slot="capsule-media"], [aria-label="Right dock"]',
    )
    .filter({ visible: true });

/**
 * The cued track where each screen shows it: the mini-player on a phone, the
 * capsule while it plays or is paused partway, otherwise the dock's Player
 * (☰ › Player). A track only cued at the start waits in the Player, so the
 * capsule does not carry it.
 */
async function nowShowing(page: Page) {
  const shown = page
    .locator('[data-slot="mini-player"], [data-slot="capsule-media"]')
    .filter({ visible: true });
  const dock = page.getByRole('region', { name: 'Right dock', exact: true });
  if (!(await shown.count()) && !(await dock.isVisible().catch(() => false)))
    await openTool(page, 'Player');
  return nowPlaying(page);
}

/** Opens the dock's Player from the track now playing. */
async function openPlayerTool(page: Page) {
  const phone = await page.locator('[data-slot="mini-player"]').isVisible();
  if (phone) {
    const openTool = page.getByRole('dialog').filter({
      has: page.getByRole('button', { name: 'Open full player' }),
    });
    if (await openTool.isVisible()) return openTool;
    await page
      .locator('[data-slot="mini-player"]')
      .locator('button')
      .first()
      .click();
    return page.getByRole('dialog');
  }
  const dock = page.getByRole('region', { name: 'Right dock', exact: true });
  const capsule = page.locator('[data-slot="capsule-media"]');
  if (await capsule.isVisible().catch(() => false)) await capsule.click();
  else if (!(await dock.isVisible().catch(() => false)))
    await openTool(page, 'Player');
  return dock;
}

/** The full backing player, one step on from the dock's Player. */
async function openFullPlayer(page: Page) {
  const tool = await openPlayerTool(page);
  await tool.getByRole('button', { name: 'Open full player' }).click();
  return page.getByRole('dialog', { name: 'Backing player' });
}

test.beforeEach(async ({ request }) => {
  await resetMedia(request);
});
// Later specs share the daemon: leave no cued track (and no mini-player) behind.
test.afterEach(async ({ request }) => {
  await resetMedia(request);
});

test('backing tracks import an MP3 through the device and play needs running audio', async ({
  page,
}) => {
  await useClassicNavigation(page);
  const list = await importFixture(page);
  const row = list
    .locator('[data-slot=library-row]')
    .filter({ hasText: title });
  await expect(row).toContainText('Mono · MP3');
  // Nothing is cued yet, so no mini-player.
  await expect(nowPlaying(page)).toHaveCount(0);
  await row.getByRole('button', { name: `Play ${title}` }).click();
  // Play cues the track, then the device refuses to start it without audio.
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Start the audio to play the track.' }),
  ).toBeVisible();
  await expect(row.getByText('Cued')).toBeVisible();
  await expect(await nowShowing(page)).toContainText(title);
  await expect(await nowShowing(page)).toContainText('0:00');
});

test('a dry guitar imports beside the recorded ones, ready to reamp', async ({
  page,
}) => {
  await page.goto('/#library/di');
  await expect(
    page.getByRole('button', { name: 'Import dry guitar…' }),
  ).toBeVisible();
  await page.getByLabel('Choose dry guitar files').setInputFiles(fixture);
  const list = page.getByRole('region', { name: 'DI and reamps' });
  await expect(
    list.getByRole('button', { name: `Play ${title}`, exact: true }),
  ).toBeVisible({ timeout: 20000 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  // It is a dry guitar, not another backing track.
  await page.goto('/#library/backing');
  await expect(page.getByText('No backing tracks yet')).toBeVisible();
});

test('backing mini-player stays on every page and opens the full player', async ({
  page,
}, testInfo) => {
  await useClassicNavigation(page);
  // Every page, every display mode and a rotation: slow on the e-paper tablet.
  test.setTimeout(180000);
  const duplicateKeys: string[] = [];
  page.on('console', (entry) => {
    if (entry.type() === 'error' && entry.text().includes('same key'))
      duplicateKeys.push(entry.text());
  });
  const list = await importFixture(page);
  await list.getByRole('button', { name: `Cue: ${title}` }).click();
  await expect(await nowShowing(page)).toContainText(title);
  for (const destination of [
    'Rig',
    'Guitars',
    'Library',
    'Levels',
    'Settings',
  ] as const) {
    const playerSheet = page.getByRole('dialog').filter({
      has: page.getByRole('button', { name: 'Open full player' }),
    });
    if (await playerSheet.isVisible()) {
      await page.keyboard.press('Escape');
      await expect(playerSheet).toBeHidden();
    }
    await goTo(page, destination);
    await expect(await nowShowing(page)).toBeVisible();
    await expect(await nowShowing(page)).toContainText(title);
    await expectBottomPlayerClear(page);
  }
  // Close the Player (a sheet, or a panel pinned beside the page) before
  // changing the display mode: a pinned panel narrows Settings.
  if (
    await page
      .getByRole('dialog')
      .isVisible()
      .catch(() => false)
  )
    await page.keyboard.press('Escape');
  // ☰ › Player is a toggle: choosing it again puts the Player away.
  if (
    await page
      .getByRole('region', { name: 'Right dock', exact: true })
      .isVisible()
      .catch(() => false)
  )
    await openTool(page, 'Player');
  for (const mode of ['stage', 'sunlight', 'epaper', 'default'] as const) {
    await setDisplayMode(page, mode);
    await expectBottomPlayerClear(page);
    await page.screenshot({
      path: testInfo.outputPath(`bottom-player-${mode}.png`),
    });
  }
  const original = page.viewportSize()!;
  await setDisplayMode(page, 'epaper');
  await page.setViewportSize({
    width: original.height,
    height: original.width,
  });
  await expectBottomPlayerClear(page);
  await page.screenshot({
    path: testInfo.outputPath('bottom-player-rotated.png'),
  });
  await page.setViewportSize(original);
  await setDisplayMode(page, 'default');
  await page.reload();
  await expect(await nowShowing(page)).toContainText(title);
  const before = page.url();
  const sheet = await openFullPlayer(page);
  await expect(sheet).toBeVisible();
  for (const viewport of [
    original,
    { width: original.height, height: original.width },
  ]) {
    await page.setViewportSize(viewport);
    if (viewport.width < 600 || viewport.width >= 1024) {
      await expect
        .poll(async () => {
          const box = await sheet.boundingBox();
          return (
            !!box &&
            Math.abs(box.y) < 2 &&
            Math.abs(box.height - viewport.height) < 2 &&
            Math.abs(box.x + box.width - viewport.width) < 2
          );
        })
        .toBe(true);
    }
  }
  await page.setViewportSize(original);
  expect(duplicateKeys).toEqual([]);

  const note = sheet.getByRole('combobox', { name: 'Echo repeats per tap' });
  await expect(note).toHaveText('Preset division');
  await note.click();
  await page.getByRole('option', { name: 'Dotted eighth' }).click();
  await expect(note).toHaveText('Dotted eighth');
  const tempo = await (await page.request.get('/api/v1/tempo')).json();
  expect(tempo.tap_note).toBe('dotted_eighth');
  await note.click();
  await page.getByRole('option', { name: 'Preset division' }).click();
  await expect(note).toHaveText('Preset division');
  await expect(sheet).toContainText('Mono · MP3');
  await expect(
    sheet.getByRole('button', { name: 'Stop track' }),
  ).toBeDisabled();
  await sheet.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(sheet.getByRole('alert')).toHaveText(
    'Start the audio to play the track.',
  );
  await sheet.getByRole('button', { name: 'Backing list' }).click();
  const picker = page.getByRole('dialog', { name: 'Backing list' });
  await expect(picker.getByText('Cued')).toBeVisible();
  await picker.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(page.url()).toBe(before);
});

test('backing tracks rename and delete, and say why a playing track stays', async ({
  page,
}) => {
  const list = await importFixture(page);
  await trackAction(page, title, 'Rename');
  const rename = page.getByRole('dialog', { name: 'Rename track' });
  await rename.getByLabel('Name').fill('Rehearsal 01');
  await rename.getByRole('button', { name: 'Save' }).click();
  await expect(rename).toHaveCount(0);
  // A phone shows the details over the list: close them to see the row.
  if (
    await page
      .getByRole('dialog')
      .filter({ hasNot: page.getByRole('button', { name: 'Close Library' }) })
      .count()
  )
    await page.keyboard.press('Escape');
  await expect(
    list.getByRole('button', { name: 'Play Rehearsal 01', exact: true }),
  ).toBeVisible();

  await page.route('**/api/v1/media/assets/*', async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    await route.fulfill({
      status: 409,
      json: {
        error: 'This file is in use. Stop the track or job first',
        code: 'conflict',
      },
    });
  });
  await trackAction(page, 'Rehearsal 01', 'Delete…');
  const confirm = page.getByRole('dialog', { name: 'Delete “Rehearsal 01”?' });
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(confirm.getByRole('alert')).toHaveText(
    'This file is in use. Stop the track or job first.',
  );
  await page.unroute('**/api/v1/media/assets/*');
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(confirm).toHaveCount(0);
  // Deleting the track dismisses its details. Escape here closes Library.
  await expect(list.getByRole('button', { name: /^Play / })).toHaveCount(0);
  await expect(page.getByText('No backing tracks yet')).toBeVisible();
});

test('backing player shows Playing with Pause and Stop track from the device stream', async ({
  page,
}) => {
  await useClassicNavigation(page);
  const track = {
    id: '01M00000000000000000000000',
    title: 'Rehearsal 01',
    frames: 48000 * 222,
    rate: 48000,
    channels: 2,
    trimDb: -6,
  };
  let snapshot = {
    revision: 10,
    state: 'playing',
    track,
    frame: 48000 * 72,
    repeat: false,
    levelDb: -6,
    order: [track.id],
    reason: null,
    notice: 'Track continued after a 0.6 s gap while the preset loaded',
    underruns: 0,
  };
  const commands: unknown[] = [];
  // The tab's one device stream: the real device state, then a playing track.
  const state = await (await page.request.get('/api/v1/state')).text();
  await page.route('**/api/v1/events', (route) =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: `retry: 60000\nevent: state\ndata: ${state}\n\nevent: player\ndata: ${JSON.stringify(snapshot)}\n\n`,
    }),
  );
  await page.route('**/api/v1/player/commands', async (route) => {
    const body = route.request().postDataJSON() as {
      command: { kind: string };
    };
    commands.push(body);
    snapshot = {
      ...snapshot,
      revision: snapshot.revision + 1,
      state: body.command.kind === 'pause' ? 'paused' : 'ready',
      frame: body.command.kind === 'stop' ? 0 : snapshot.frame,
      notice: null as unknown as string,
    };
    await route.fulfill({ json: snapshot });
  });
  await page.goto('/#rig');
  const bar = nowPlaying(page);
  await expect(bar).toContainText('Rehearsal 01');
  await expect(bar).toContainText(/1:1\d/);
  // The dock's Player has the transport and says why the track moved on.
  const tool = await openPlayerTool(page);
  await expect(tool).toContainText('Track continued after a 0.6 s gap');
  await expect(
    tool.getByRole('button', { name: 'Pause', exact: true }),
  ).toBeVisible();
  await tool.getByRole('button', { name: 'Stop track' }).click();
  await expect(
    tool.getByRole('button', { name: 'Play', exact: true }),
  ).toBeVisible();
  expect(commands).toEqual([
    expect.objectContaining({
      origin: 'ui',
      command: { kind: 'stop' },
      requestId: expect.any(String),
    }),
  ]);
});

test('backing player switches learn and clear in Controller setup', async ({
  page,
}) => {
  let map = {
    revision: 'e2e-map-1',
    input: 'hw:E2E,0,0',
    channel: 1,
    entries: [],
    navigation: {
      backing: { play_pause: { controller: 20, program: null }, level: 7 },
    },
  };
  const updates: { navigation: typeof map.navigation }[] = [];
  await page.route('**/api/v1/midi/map', async (route) => {
    if (route.request().method() === 'POST') {
      const update = route.request().postDataJSON() as typeof map & {
        expected_revision: string;
      };
      updates.push(update);
      map = {
        ...map,
        revision: `e2e-map-${updates.length + 1}`,
        navigation: update.navigation,
      };
    }
    await route.fulfill({ json: map });
  });
  await page.goto('/#settings/midi');
  const group = page.getByRole('region', { name: 'Backing player' });
  await expect(group).toBeVisible();
  for (const label of [
    'Play/Pause',
    'Stop track',
    'Next track',
    'Previous track',
    'Back 10 s',
    'Forward 10 s',
    'Level knob',
  ])
    await expect(
      group.getByRole('button', { name: `Learn ${label}`, exact: true }),
    ).toBeVisible();
  await expect(group.getByText('CC 20 · press')).toBeVisible();
  await expect(group.getByText('CC 7 · any value')).toBeVisible();
  // Learning waits for a connected controller on running audio.
  await expect(
    group.getByRole('button', { name: /Learn.*Stop track/ }),
  ).toBeDisabled();
  await group.getByRole('button', { name: /Clear.*Play\/Pause/ }).click();
  await expect(group.getByText('CC 20 · press')).toHaveCount(0);
  expect(updates.at(-1)?.navigation).toEqual({
    backing: { play_pause: null, level: 7 },
  });
});

test('backing player on e-paper uses the bottom bar, words and step buttons', async ({
  page,
}) => {
  await useClassicNavigation(page);
  const list = await importFixture(page);
  await list.getByRole('button', { name: `Cue: ${title}` }).click();
  await setDisplayMode(page, 'epaper');
  const bar = await nowShowing(page);
  await expect(bar).toContainText('0:00');
  // The shared bottom area keeps the phone's mini player above its
  // navigation and clear of scrollable content.
  await expectBottomPlayerClear(page);
  const sheet = await openFullPlayer(page);
  await expect(sheet.getByRole('slider')).toHaveCount(0);
  await expect(sheet).toContainText('READY · Position 0:00');
  for (const label of ['Previous', 'Back 10 s', 'Play', 'Fwd 10 s', 'Next'])
    await expect(
      sheet.getByRole('button', { name: label, exact: true }),
    ).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: 'Raise level' }),
  ).toBeVisible();
  await sheet.getByRole('button', { name: 'Close dialog' }).click();
  await setDisplayMode(page, 'default');
});

test('backing click level follows two viewers without replacing the timing or loop', async ({
  page,
  context,
  request,
}) => {
  await useClassicNavigation(page);
  await importFixture(page);
  const catalog = await (await request.get('/api/v1/media')).json();
  const asset = catalog.assets.find(
    (item: { title: string }) => item.title === title,
  ).id;
  async function command(kind: string, fields: Record<string, unknown>) {
    const response = await request.post('/api/v1/player/commands', {
      data: {
        requestId: crypto.randomUUID(),
        origin: 'api',
        command: { kind, ...fields },
      },
    });
    expect(response.ok(), await response.text()).toBe(true);
  }
  await command('cue', { asset });
  await command('set_practice_range', { range: { a: 0, b: 6000 } });
  await command('set_speed', { percent: 75 });
  await command('set_click', {
    click: { kind: 'manual', bpm_tenths: 980, first_frame: 100, level_db: -18 },
  });
  const second = await context.newPage();
  try {
    await second.goto('/#rig');
    for (const viewer of [page, second]) {
      const player = await openFullPlayer(viewer);
      await player.getByRole('button', { name: 'Metronome' }).click();
    }
    const knob = (viewer: Page) =>
      viewer.getByRole('slider', { name: 'Click level' });
    await expect(knob(second)).toHaveAttribute('aria-valuenow', '-18');
    const before = await (await request.get('/api/v1/player')).json();
    const gestures: string[] = [];
    second.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/v1/player/commands'))
        gestures.push(r.postDataJSON().command.kind);
    });
    await knob(second).focus();
    const sent = second.waitForRequest(
      (r) =>
        r.method() === 'POST' && r.url().endsWith('/api/v1/player/commands'),
    );
    await knob(second).press('ArrowLeft');
    expect((await sent).postDataJSON()).toMatchObject({
      expectedCue: asset,
      command: { kind: 'set_click_level', level_db: -19 },
    });
    await expect(knob(page)).toHaveAttribute('aria-valuenow', '-19');
    const after = await (await request.get('/api/v1/player')).json();
    expect(gestures).toEqual(['set_click_level']);
    expect(after.click).toEqual({ ...before.click, level_db: -19 });
    expect(after).toMatchObject({
      track: before.track,
      frame: before.frame,
      range: before.range,
      speedPercent: 75,
    });
  } finally {
    await second.close();
  }
});

test('Focus can cue an imported backing track and bring it back from the rig', async ({
  page,
}) => {
  const list = await importFixture(page);
  await list.getByRole('button', { name: 'Cue: ' + title }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page
    .getByRole('menuitemcheckbox', { name: 'Player', exact: true })
    .click();
  await expect(
    page.getByRole('region', { name: 'Backing track', exact: true }),
  ).toContainText(title);
  await page.getByRole('button', { name: 'Open full player' }).click();
  const dialog = page.getByRole('dialog', { name: 'Backing player' });
  if (page.viewportSize()!.width < 768) {
    await expect(dialog).toContainText(title);
    return;
  }
  await expect(dialog).toHaveCount(0);
  for (const [option, name] of [
    ['Dock left', 'Left dock'],
    ['Float', 'Player, floating'],
    ['Dock bottom', 'Bottom dock'],
    ['Dock right', 'Right dock'],
  ] as const) {
    await page
      .getByRole('button', { name: 'Player: where to keep it' })
      .click();
    await page
      .getByRole('menuitem', { name: new RegExp('^' + option) })
      .click();
    const zone = page.getByRole('region', { name, exact: true });
    await expect(zone).toContainText(title);
    await expect(
      zone.getByRole('button', { name: 'Stop track' }),
    ).toBeVisible();
    await expect(
      zone.getByRole('button', { name: 'Stop track' }),
    ).toBeDisabled();
    await expect(
      zone.getByRole('button', { name: 'Compact player' }),
    ).toBeVisible();
  }
  await page.getByRole('button', { name: 'Minimise the right dock' }).click();
  await page.getByRole('button', { name: 'Open the right dock' }).click();
  await page.getByRole('button', { name: 'Compact player' }).click();
  await expect(
    page.getByRole('region', { name: 'Backing track', exact: true }),
  ).toContainText(title);
});

test('Focus track selection returns to the expanded dock', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Phones use a sheet');
  await importFixture(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page
    .getByRole('menuitemcheckbox', { name: 'Player', exact: true })
    .click();
  await page.getByRole('button', { name: 'Open full player' }).click();
  await page.getByRole('button', { name: 'Choose track' }).click();
  await page.getByRole('button', { name: 'Cue ' + title }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Right dock' })).toContainText(
    title,
  );
  await expect(
    page.getByRole('button', { name: 'Compact player' }),
  ).toBeVisible();
});

test('saved section cues restore exact source frames at reduced speed without changing the rig', async ({
  page,
  request,
}) => {
  await useClassicNavigation(page);
  await importFixture(page);
  const asset = (await (await request.get('/api/v1/media')).json()).assets[0]
    .id;
  const sheets = '/api/v1/media/sheets';
  const registry = await (await request.get(sheets)).json();
  const created = await (
    await request.post(sheets, {
      data: {
        expected: registry.registry_revision,
        title: 'Rehearsal',
        format: 'markdown',
        source: '## Solo\nHold the note',
      },
    })
  ).json();
  const link = await request.put(sheets + '/links', {
    data: {
      expected: created.registry_revision,
      target: { kind: 'track', asset },
      sheet: created.sheet.id,
    },
  });
  expect(link.ok(), await link.text()).toBe(true);
  async function command(kind: string, fields: Record<string, unknown>) {
    const response = await request.post('/api/v1/player/commands', {
      data: {
        requestId: crypto.randomUUID(),
        origin: 'api',
        command: { kind, ...fields },
      },
    });
    expect(response.ok(), await response.text()).toBe(true);
  }
  await command('cue', { asset });
  const range = { a: 1223, b: 15555 };
  await command('set_practice_range', { range });
  await command('set_speed', { percent: 75 });
  const writes: string[] = [];
  page.on('request', (r) => {
    if (
      r.method() === 'POST' &&
      /\/(rig-audio|player\/commands)$/.test(r.url())
    )
      writes.push(r.url());
  });
  const showPlayer = async () => {
    const full = page.getByRole('button', { name: 'Open full player' });
    if (!(await full.isVisible())) await openTool(page, 'Player');
    return full;
  };
  const openCues = async () => {
    await (await showPlayer()).click();
    return page.getByRole('dialog', { name: 'Backing player' });
  };
  const tool = await openCues();
  await tool.getByText('Section cues', { exact: true }).click();
  await tool.getByRole('button', { name: 'Save A–B' }).click();
  await tool.getByRole('button', { name: '1 · Solo' }).click();
  await tool.getByLabel('Scene reminder (optional)').fill('Lead');
  await tool.getByRole('button', { name: 'Save cue', exact: true }).click();
  await expect(tool.getByText('Section cues saved.')).toBeVisible();
  expect(writes).toEqual([]);
  const read = async () => (await request.get('/api/v1/player')).json();
  const saved = await (
    await request.get(sheets + '/' + created.sheet.id)
  ).json();
  expect(saved.section_cues).toMatchObject([
    { asset, name: 'Solo', scene: 'Lead', ...range },
  ]);
  await command('set_practice_range', { range: null });
  await command('seek_to', { frame: 0 });
  await page.reload();
  await showPlayer();
  const strip = page.getByRole('button', { name: /Section cues.*Next · Solo/ });
  await strip.click();
  await page
    .getByRole('dialog', { name: 'Jump to section' })
    .getByRole('button', { name: 'Cue' })
    .click();
  await expect.poll(async () => (await read()).frame).toBe(range.a);
  await expect(
    page.getByRole('button', { name: /Now · Solo \/ Lead/ }),
  ).toBeVisible();
  const reopened = await openCues();
  await reopened.getByText('Section cues', { exact: true }).click();
  await expect(reopened.getByText('Scene · Lead')).toBeVisible();
  await reopened.getByRole('button', { name: 'Cue', exact: true }).click();
  await expect.poll(async () => (await read()).frame).toBe(range.a);
  await reopened.getByRole('button', { name: 'Loop', exact: true }).click();
  await expect
    .poll(read)
    .toMatchObject({ speedPercent: 75, range, track: { id: asset } });
  const cueRow = reopened.getByRole('group', { name: /^Solo ·/ });
  await cueRow.getByRole('button', { name: 'Edit' }).click();
  await reopened.getByLabel('Section name').fill('Last solo');
  await reopened.getByRole('button', { name: 'Save cue' }).click();
  const last = reopened.getByRole('group', { name: /^Last solo ·/ });
  await expect(last).toBeVisible();
  await last.getByRole('button', { name: 'Remove' }).click();
  await last.getByRole('button', { name: 'Remove cue' }).click();
  await expect(last).toHaveCount(0);
  await reopened.getByRole('button', { name: 'Mark here' }).click();
  await reopened.getByLabel('Section name').fill('Intro');
  const path = sheets + '/' + created.sheet.id;
  const latest = await (await request.get(path)).json();
  expect(latest.section_cues ?? []).toEqual([]);
  const concurrent = await request.patch(path, {
    data: {
      expected: latest.revision,
      title: latest.title,
      format: latest.format,
      source: '## Updated lyrics',
    },
  });
  expect(concurrent.ok()).toBe(true);
  await reopened.getByRole('button', { name: 'Save cue' }).click();
  await expect(
    reopened.getByRole('alert').filter({ hasText: 'Reload cues' }),
  ).toBeVisible();
  await expect(reopened.getByLabel('Section name')).toHaveValue('Intro');
  expect((await (await request.get(path)).json()).source).toEqual(
    '## Updated lyrics',
  );
  expect((await read()).range).toEqual(range);
  expect(writes.filter((url) => url.endsWith('/rig-audio'))).toEqual([]);
});
