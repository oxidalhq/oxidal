// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

import { minePresetAction, selectWorkspaceSection } from './display';

test('Gapless Bank manages a saved rig without starting audio', async ({
  page,
  request,
}, info) => {
  const name = `Bank ${info.project.name} ${Date.now()}`;
  const state = async () =>
    await (await request.get('/api/v1/rig-audio')).json();
  const before = await state();
  await page.goto('/#library/mine');
  await page.getByRole('button', { name: 'New preset' }).click();
  const create = page.getByRole('dialog', { name: 'New preset' });
  await create.getByLabel('Name').fill(name);
  await create.getByRole('button', { name: 'Create preset' }).click();
  await expect(create).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Search presets' }).fill(name);
  await minePresetAction(page, name, 'Add to Gapless Bank');
  await expect(
    page.getByRole('button', { name: /^Select for bank ·/ }),
  ).toBeEnabled();
  await selectWorkspaceSection(page, 'Library', 'Gapless Bank');
  const bank = page.getByRole('region', { name: 'Manage Gapless Bank' });
  await expect(
    bank.getByRole('button', { name: `Switch to ${name}` }),
  ).toBeDisabled();
  await bank.getByRole('button', { name: `Pin ${name}` }).click();
  await expect(
    bank.getByRole('button', { name: `Unpin ${name}` }),
  ).toBeEnabled();
  await page.reload();
  await expect(
    bank.getByRole('button', { name: `Unpin ${name}` }),
  ).toBeVisible();
  // The name opens the row's settings at every size.
  await bank.getByRole('button', { name: new RegExp(`^${name} `) }).click();
  await expect(bank.getByLabel('Fade (ms)').first()).toBeVisible();
  await expect(
    page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).resolves.toBe(true);
  await bank
    .getByRole('button', { name: `Remove ${name} from Gapless Bank` })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Remove', exact: true })
    .click();
  await expect(bank.getByText(name, { exact: true })).toHaveCount(0);
  const picker = page.getByRole('dialog', { name: 'Add to Gapless Bank' });
  await bank.getByRole('button', { name: 'Add presets' }).click();
  await picker.getByRole('searchbox').fill(name);
  await picker.getByText(name, { exact: true }).click();
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(bank.getByText(name, { exact: true })).toHaveCount(0);
  await bank.getByRole('button', { name: 'Add presets' }).click();
  await expect(picker.getByRole('searchbox')).toHaveValue('');
  await expect(picker.getByRole('checkbox', { name })).not.toBeChecked();
  await picker.getByText(name, { exact: true }).click();
  await picker.getByRole('button', { name: 'Add 1 to the bank' }).click();
  await expect(picker).toHaveCount(0);
  await expect(bank.getByRole('button', { name: `Pin ${name}` })).toBeEnabled();
  // The name opens the row's settings at every size.
  await bank.getByRole('button', { name: new RegExp(`^${name} `) }).click();
  await bank
    .getByRole('button', { name: `Remove ${name} from Gapless Bank` })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Remove', exact: true })
    .click();
  await expect(bank.getByText(name, { exact: true })).toHaveCount(0);
  const after = await state();
  expect(after.session).toBe(before.session);
  expect(after.phase).toBe(before.phase);
});

test('Add presets saves an imported TONE3000 chain as a bank rig and keeps the original', async ({
  page,
  request,
}) => {
  const bytes = readFileSync(
    new URL(
      '../../../crates/oxidal-presets/tests/fixtures/authored-legacy.t3kpreset',
      import.meta.url,
    ),
  );
  // Keep the binary name field the same length, unique per browser run.
  bytes.write(Date.now().toString(36).slice(-7), bytes.indexOf('Fixture'));
  const imported = await request.post('/api/v1/presets', {
    data: bytes,
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  expect(imported.ok(), await imported.text()).toBe(true);
  const { name, sha256 } = await imported.json();
  const url = '/api/v1/presets/keep-ready';
  const saved = await (await request.get(url)).json();
  await page.goto('/#library/gapless');
  const bank = page.getByRole('region', { name: 'Manage Gapless Bank' });
  await bank.getByRole('button', { name: 'Add presets' }).click();
  const picker = page.getByRole('dialog', { name: 'Add to Gapless Bank' });
  const source = picker.getByRole('combobox', { name: 'Preset source' });
  const chain = picker.getByRole('checkbox', { name });
  await expect(source).toHaveText('Mine');
  await expect(chain).toHaveCount(0);
  await source.click();
  await page.getByRole('option', { name: 'Oxidal', exact: true }).click();
  await expect(source).toHaveText('Oxidal');
  await expect(chain).toHaveCount(0);
  await source.click();
  await page.getByRole('option', { name: 'TONE3000', exact: true }).click();
  await expect(source).toHaveText('TONE3000');
  await picker.getByRole('searchbox').fill(name);
  await chain.check();
  await expect(chain).toBeChecked();
  await expect(
    picker.getByText(/1 new rig will be saved in Mine/),
  ).toBeVisible();
  try {
    await picker
      .getByRole('button', { name: 'Create and add 1 to the bank' })
      .click();
    await expect(picker).toHaveCount(0);
    await page.reload();
    await expect(
      bank.getByRole('button', { name: `Pin ${name}` }),
    ).toBeVisible();
    const { revisions } = await (await request.get(url)).json();
    expect(revisions).toEqual([...saved.revisions, expect.any(String)]);
    const rig = await request.get(`/api/v1/presets/rigs/${revisions.at(-1)}`);
    expect((await rig.json()).manifest.resources).toEqual([
      expect.objectContaining({ sha256 }),
    ]);
    const original = await request.get(`/api/v1/presets/${sha256}/original`);
    expect(await original.body()).toEqual(bytes);
  } finally {
    expect((await request.post(url, { data: saved })).ok()).toBe(true);
  }
});

test('dragging a bank handle saves the order without moving the MIDI targets', async ({
  page,
  request,
  hasTouch,
}) => {
  const url = '/api/v1/presets/keep-ready';
  const get = async () => (await request.get(url)).json();
  const saved = await get();
  const revisions = ['ab', 'cd', 'ef'].map((x) => x.repeat(32));
  const seed = await request.post(url, {
    data: { revisions: [...revisions, ...saved.revisions] },
  });
  expect(seed.ok()).toBe(true);
  const initial = (await seed.json()).entries;
  try {
    await page.goto('/#library/gapless');
    const bank = page.getByRole('region', { name: 'Manage Gapless Bank' });
    const handles = bank.getByRole('button', { name: /^Move .*position / });
    await expect(handles.first()).toBeVisible();
    await handles.nth(2).scrollIntoViewIfNeeded();
    const from = (await handles.nth(2).boundingBox())!;
    const to = (await handles.first().boundingBox())!;
    if (hasTouch) {
      const session = await page.context().newCDPSession(page);
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: from.x + 10, y: from.y + 10 }],
      });
      for (let i = 1; i <= 8; i++) {
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [
            { x: to.x + 10, y: from.y + 4 + ((to.y - from.y) * i) / 8 },
          ],
        });
      }
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
      await session.detach();
    } else {
      await page.mouse.move(from.x + 10, from.y + 10);
      await page.mouse.down();
      await page.mouse.move(to.x + 10, to.y + 4, { steps: 10 });
      await page.mouse.up();
    }
    const after = [initial[2], initial[0], initial[1], ...initial.slice(3)];
    await expect.poll(async () => (await get()).entries).toEqual(after);
    await page.reload();
    // The key moves the row that the drag put first, as the saved order shows.
    await expect(handles.first()).toBeVisible();
    await handles.first().press('ArrowDown');
    await expect
      .poll(async () => (await get()).entries)
      .toEqual([initial[0], initial[2], initial[1], ...initial.slice(3)]);
  } finally {
    expect((await request.post(url, { data: saved })).ok()).toBe(true);
  }
});
