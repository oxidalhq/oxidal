import { expect, test } from '@playwright/test';

import type { MidiMap, MidiMapUpdate } from '../src/api';

test('Chocolate programs survive a reload and stay tied to the selected rig', async ({
  page,
}) => {
  const id = 'a'.repeat(64);
  const revision = 'b'.repeat(64);
  let map: MidiMap = {
    revision: 'start',
    input: 'hw:SINCO,0,0',
    channel: 1,
    entries: [],
  };
  await page.route('**/api/v1/midi/map', async (route) => {
    if (route.request().method() === 'POST') {
      const update = route.request().postDataJSON() as MidiMapUpdate;
      map = {
        ...map,
        revision: 'saved',
        bank_profiles: update.bank_profiles ?? [],
      };
    }
    await route.fulfill({ json: map });
  });
  let removed = false;
  const replacement = 'c'.repeat(64);
  await page.route('**/api/v1/presets/keep-ready', async (route) => {
    await route.fulfill({
      json: removed
        ? { revisions: [revision], entries: [{ id: replacement, revision }] }
        : { revisions: [revision], entries: [{ id, revision }] },
    });
  });
  await page.goto('/#settings/midi');
  const open = page.getByRole('button', { name: /Gapless Bank programs/ });
  await open.click();
  const type = page.getByRole('combobox', {
    name: 'Program layout',
    exact: true,
  });
  await type.selectOption('chocolate');
  await expect(
    page.getByRole('combobox', { name: /A · Program 5/ }),
  ).toHaveValue(id);
  await page.getByRole('button', { name: 'Save program layout' }).click();
  await expect
    .poll(() => map.bank_profiles?.[0]?.entries)
    .toEqual([id, null, null, null]);
  removed = true;
  await page.reload();
  await open.click();
  await expect(type).toHaveValue('chocolate');
  await expect(
    page
      .getByRole('combobox', { name: /A · Program 5/ })
      .locator('option:checked'),
  ).toHaveText('Removed from bank');
  await page.getByRole('button', { name: 'Match bank order' }).click();
  await expect(
    page.getByRole('combobox', { name: /A · Program 5/ }),
  ).toHaveValue(replacement);
  expect(map.bank_profiles?.[0]?.entries[0]).toBe(id);
  await page.getByRole('button', { name: 'Save program layout' }).click();
  await expect
    .poll(() => map.bank_profiles?.[0]?.entries)
    .toEqual([replacement, null, null, null]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
