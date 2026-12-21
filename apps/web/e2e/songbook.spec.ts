// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, type Page, test } from '@playwright/test';

import { openTool } from './display';

async function openSheet(page: Page, title: string) {
  await page.goto('/#library/songbook');
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  await expect(
    page.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
}

test('songbook imports exact UTF-8, renders text safely and stays usable in both orientations', async ({
  page,
  request,
}, info) => {
  await request.post('/api/v1/protect', { data: { on: false } });
  const title = `Sheet-${info.project.name}-${Date.now()}`;
  const literal = 'Literal <img src=x onerror="window.songbookHtmlRan=true">';
  const source = `\ufeff{title: ${title}}\r\n{key: G}\r\n[G]Words and chords\r\n${literal}\r\n`;
  await page.goto('/#library/songbook');
  await expect(
    page.getByRole('button', { name: 'New song', exact: true }),
  ).toBeEnabled();
  await page.getByLabel('Import chord sheet', { exact: true }).setInputFiles({
    name: 'rehearsal.cho',
    mimeType: 'text/plain',
    buffer: Buffer.from(source, 'utf8'),
  });
  await expect(
    page.getByRole('textbox', { name: 'Title', exact: true }),
  ).toHaveValue(title);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: 'Words and chords' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
  await expect(page.getByText(literal, { exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="sheet-viewer"] img')).toHaveCount(0);
  const saved = await (
    await request.get('/api/v1/media/sheets?limit=50')
  ).json();
  const sheet = saved.sheets.find(
    (item: { title: string }) => item.title === title,
  );
  expect(sheet).toBeTruthy();
  const exported = await request.get(`/api/v1/media/sheets/${sheet.id}/export`);
  expect(exported.ok()).toBe(true);
  expect(await exported.body()).toEqual(Buffer.from(source, 'utf8'));
  await page.reload();
  await expect(
    page.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
  const original = page.viewportSize()!;
  for (const viewport of [
    original,
    { width: original.height, height: original.width },
  ]) {
    await page.setViewportSize(viewport);
    await expect(
      page.getByRole('button', { name: 'Edit', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  }
});

test('songbook two viewers retain a stale draft and explicitly replace the reviewed saved revision', async ({
  page,
  context,
  request,
}, info) => {
  await request.post('/api/v1/protect', { data: { on: false } });
  const title = `Conflict-${info.project.name}-${Date.now()}`;
  const list = await (await request.get('/api/v1/media/sheets')).json();
  const created = await request.post('/api/v1/media/sheets', {
    data: {
      expected: list.registry_revision,
      title,
      format: 'text',
      source: 'Original words',
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  await openSheet(page, title);
  const other = await context.newPage();
  await openSheet(other, title);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Words and chords' })
    .fill('My retained words');
  await other.getByRole('button', { name: 'Edit', exact: true }).click();
  await other
    .getByRole('textbox', { name: 'Words and chords' })
    .fill('Other viewer saved words');
  await other.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    other.getByRole('textbox', { name: 'Words and chords' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.getByText('The saved version changed. Your text has been kept.'),
  ).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: 'Words and chords' }),
  ).toHaveValue('My retained words');
  await page.getByRole('button', { name: 'Read latest saved text' }).click();
  await expect(
    page.getByText('Other viewer saved words', { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Replace latest with my draft' })
    .click();
  await expect(
    page.getByRole('textbox', { name: 'Words and chords' }),
  ).toHaveCount(0);
  await other.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(
    other.getByText('My retained words', { exact: true }),
  ).toBeVisible();
  await other.close();
});

test('songbook dock remembers placement through close, rotation and reload without audio commands', async ({
  page,
}) => {
  // These cases use the Classic tools menu while on the Songbook page.
  await page.addInitScript(() =>
    localStorage.setItem('oxidal.rig.layout', JSON.stringify('classic')),
  );
  await page.goto('/#library/songbook');
  await expect(
    page.getByRole('button', { name: 'Menu', exact: true }),
  ).toBeVisible();
  const writes: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      /\/api\/v1\/(audio|rig\/audio|graph\/audio|media\/player)(?:\/|$)/.test(
        new URL(request.url()).pathname,
      )
    )
      writes.push(request.url());
  });
  const original = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 800 });
  await openTool(page, 'Sheet');
  // A wide screen docks it at the right, as a tab.
  const dock = page.getByRole('region', { name: 'Right dock', exact: true });
  await expect(dock.getByRole('tab', { name: 'Sheet' })).toBeVisible();
  await dock.getByRole('button', { name: 'Sheet: where to keep it' }).click();
  await page.getByRole('menuitem', { name: 'Float', exact: true }).click();
  const panel = page.getByRole('region', {
    name: 'Sheet, floating',
    exact: true,
  });
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(1280);
  // A phone shows the same tool in its one bottom sheet.
  await page.setViewportSize({ width: 393, height: 852 });
  await openTool(page, 'Sheet');
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('tab', { name: 'Sheet' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });
  // This browser keeps where the tool is.
  await expect(panel).toBeVisible();
  await page.reload();
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Close Sheet', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await page.setViewportSize(original);
  expect(writes).toEqual([]);
});

test('opening and moving the player, tuner and venue tools leaves the device controls alone', async ({
  page,
}) => {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() !== 'GET' &&
      /\/api\/v1\/(player\/commands|tuner|venues)(?:\/|$)/.test(
        new URL(request.url()).pathname,
      )
    )
      writes.push(request.url());
  });
  // These cases use the Classic tools menu while on the Songbook page.
  await page.addInitScript(() =>
    localStorage.setItem('oxidal.rig.layout', JSON.stringify('classic')),
  );
  await page.goto('/#library/songbook');
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const title of ['Player', 'Tuner', 'Venue EQ']) {
    await openTool(page, title);
    const dock = page.getByRole('region', { name: 'Right dock', exact: true });
    await expect(dock.getByRole('tab', { name: title })).toBeVisible();
    await dock
      .getByRole('button', { name: `${title}: where to keep it` })
      .click();
    await page.getByRole('menuitem', { name: 'Float', exact: true }).click();
    const panel = page.getByRole('region', {
      name: `${title}, floating`,
      exact: true,
    });
    await expect(panel).toBeVisible();
    await panel
      .getByRole('button', { name: 'Close ' + title, exact: true })
      .click();
    await expect(panel).toHaveCount(0);
  }
  expect(writes).toEqual([]);
});

test('songbook sections survive saving and jump to the second chorus and back to the beginning', async ({
  page,
  request,
}, info) => {
  await request.post('/api/v1/protect', { data: { on: false } });
  const title = 'Sections-' + info.project.name + '-' + Date.now();
  await page.goto('/#library/songbook');
  await page.getByRole('button', { name: 'New song', exact: true }).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title);
  const words = page.getByRole('textbox', { name: 'Words and chords' });
  await words.fill(
    '{soc}\nFirst hook\n{eoc}\n' + '[Am]Verse line\n'.repeat(45),
  );
  await page.getByRole('button', { name: 'Add section', exact: true }).click();
  await page.getByRole('button', { name: 'Chorus', exact: true }).click();
  await page.getByRole('button', { name: 'Insert section' }).click();
  await expect(words).toBeFocused();
  await page.keyboard.insertText('Last hook');
  await expect(words).toHaveValue(
    /\{start_of_chorus: Chorus\}\nLast hook\n\{end_of_chorus\}$/,
  );
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(words).toHaveCount(0);
  await page.reload();
  const menu = page.getByRole('button', { name: 'Sections', exact: true });
  await menu.click();
  await page.getByRole('button', { name: '2 Chorus', exact: true }).click();
  const target = page
    .getByRole('heading', { name: 'Chorus', exact: true })
    .last();
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await expect(page.getByText('Last hook')).toBeInViewport();
  await menu.click();
  await page.getByRole('button', { name: 'Top of song' }).click();
  await expect(page.getByText('First hook')).toBeInViewport();
});
