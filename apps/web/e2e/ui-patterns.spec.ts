// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, test } from '@playwright/test';

import { openSounds, useClassicNavigation } from './display';

test('TONE3000 discovery keeps its empty state full width and returns keyboard focus', async ({
  page,
}, testInfo) => {
  await useClassicNavigation(page);
  await page.route('**/api/v1/tone3000/tones?*', (route) =>
    route.fulfill({ json: { data: [], total_pages: 1 } }),
  );
  await page.goto('/#library');
  await expect(
    page.getByRole('complementary', { name: 'DSP and system resources' }),
  ).toHaveAttribute('data-connected', 'true');
  await openSounds(page);
  const launch = page
    .getByRole('region', { name: 'Tones and IRs library' })
    .getByRole('button', { name: 'Get from TONE3000', exact: true });
  await launch.click();
  const dialog = page.getByRole('dialog', { name: 'Get NAM models' });
  // The shared TONE3000 browser: its count, and a plain empty message that
  // runs the full width of the list.
  await expect(dialog.getByRole('status').first()).toContainText(
    '0 from TONE3000',
  );
  const empty = dialog.getByText('Nothing in this TONE3000 list matches.');
  await expect(empty).toBeVisible();
  const widths = await empty.evaluate((element) => ({
    content: element.parentElement!.getBoundingClientRect().width,
    empty: element.getBoundingClientRect().width,
  }));
  expect(widths.empty).toBeGreaterThanOrEqual(widths.content - 2);
  // The search and gear filter sit clear of each other.
  const a = (await dialog
    .getByRole('searchbox', { name: 'Search models' })
    .boundingBox())!;
  const b = (await dialog
    .getByRole('combobox', { name: 'Gear' })
    .boundingBox())!;
  expect(
    b.x >= a.x + a.width || b.y >= a.y + a.height || a.y >= b.y + b.height,
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('ir-empty-state.png'),
    fullPage: true,
  });
  await dialog.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(launch).toBeFocused();
});
