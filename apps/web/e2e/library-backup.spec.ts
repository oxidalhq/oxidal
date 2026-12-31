// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * Saving and loading a library backup against the real daemon. Each test
 * makes the one chord sheet or dry guitar it needs and removes it again.
 */
const sheetTitle = 'Backup test song';

type SheetList = {
  registry_revision: string;
  sheets: { id: string; title: string; revision: string }[];
};

async function sheetList(request: APIRequestContext) {
  return (await (
    await request.get('/api/v1/media/sheets')
  ).json()) as SheetList;
}

async function sheets(request: APIRequestContext) {
  const list = await sheetList(request);
  return list.sheets.filter((sheet) => sheet.title === sheetTitle);
}

async function removeSheet(request: APIRequestContext) {
  for (const sheet of await sheets(request)) {
    const { registry_revision } = await sheetList(request);
    const response = await request.delete(`/api/v1/media/sheets/${sheet.id}`, {
      data: { expected: sheet.revision, registry_revision },
    });
    expect(response.ok(), await response.text()).toBe(true);
  }
}

async function noSideScroll(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test.beforeEach(async ({ request }) => {
  await request.post('/api/v1/protect', { data: { on: false } });
  await request.delete('/api/v1/restore');
  await removeSheet(request);
  const made = await request.post('/api/v1/media/sheets', {
    data: {
      expected: (await sheetList(request)).registry_revision,
      title: sheetTitle,
      format: 'chordpro',
      source: `{title: ${sheetTitle}}\n[Am]La la`,
    },
  });
  expect(made.ok(), await made.text()).toBe(true);
});
test.afterEach(async ({ request }) => {
  await request.delete('/api/v1/restore');
  await removeSheet(request);
});

/** Saves a backup with the page's own link and returns the file. */
async function save(page: Page) {
  await page.goto('/#settings/maintenance');
  const link = page.getByRole('link', { name: 'Download backup' });
  await expect(link).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    link.click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^oxidal-backup-\d{4}-\d{2}-\d{2}\.tar$/,
  );
  return readFile(await download.path());
}

async function choose(page: Page, buffer: Buffer) {
  await page.getByLabel('Choose an Oxidal backup').setInputFiles({
    name: 'oxidal-backup.tar',
    mimeType: 'application/x-tar',
    buffer,
  });
}

test('library backup saves a file, shows what is new and adds it', async ({
  page,
  request,
}) => {
  const file = await save(page);
  await removeSheet(request);
  await choose(page, file);
  await expect(page.getByText('Ready to add', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Also adds: .*chord sheets/)).toBeVisible();
  expect(await sheets(request)).toHaveLength(0);
  await noSideScroll(page);
  await page.getByRole('button', { name: /^Add .*to this Oxidal$/ }).click();
  await expect(page.getByText('Backup loaded', { exact: true })).toBeVisible();
  expect(await sheets(request)).toHaveLength(1);
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  // The same file again changes nothing.
  await choose(page, file);
  await expect(
    page.getByText('Everything is already here', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Choose a backup…' }),
  ).toBeVisible();
  expect(await sheets(request)).toHaveLength(1);
});

test('library backup refuses a damaged file and leaves the library alone', async ({
  page,
  request,
}) => {
  const file = await save(page);
  await removeSheet(request);
  const place = file.indexOf(sheetTitle);
  expect(place).toBeGreaterThan(0);
  file[place] = 'b'.charCodeAt(0);
  await choose(page, file);
  await expect(
    page.getByText('This backup was not loaded', { exact: true }),
  ).toBeVisible();
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Choose a backup…' }),
  ).toBeVisible();
  expect(await sheets(request)).toHaveLength(0);
});

test('library backup carries on with an upload another page started', async ({
  page,
  request,
}) => {
  const file = await save(page);
  await removeSheet(request);
  const started = (await (
    await request.post('/api/v1/restore', {
      data: { name: 'oxidal-backup.tar', bytes: file.length },
    })
  ).json()) as { id: string };
  const part = await request.put(`/api/v1/restore/${started.id}?offset=0`, {
    data: file.subarray(0, 700),
  });
  expect(part.ok(), await part.text()).toBe(true);
  await page.reload();
  await expect(
    page.getByText('Another screen is sending a backup', { exact: true }),
  ).toBeVisible();
  await choose(page, file);
  await expect(page.getByText('Ready to add', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Choose a backup…' }),
  ).toBeVisible();
  expect(await sheets(request)).toHaveLength(0);
});

test('library backup keeps saving but not loading while Protect is on', async ({
  page,
  request,
}) => {
  await request.post('/api/v1/protect', { data: { on: true } });
  try {
    await save(page);
    await expect(
      page.getByText('Protect is on. You can save a backup, but not load one.'),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Choose a backup…' }),
    ).toBeDisabled();
  } finally {
    await request.post('/api/v1/protect', { data: { on: false } });
  }
});
