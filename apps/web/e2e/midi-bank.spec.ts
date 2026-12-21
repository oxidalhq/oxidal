// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, test } from '@playwright/test';

import type { MidiMap, MidiMapUpdate } from '../src/api';

test('Chocolate saves Auto Scene and a second rig page without changing another input', async ({
  page,
  request,
}) => {
  const url = '/api/v1/midi/map';
  const read = async (): Promise<MidiMap> => (await request.get(url)).json();
  const { revision, ...original } = await read();
  const firstRig = 'a'.repeat(64);
  const secondRig = 'b'.repeat(64);
  const chocolate = {
    input: 'hw:SINCO,0,0',
    channel: 1,
    chocolate: true,
    scenes: 4,
    entries: [firstRig, null, null, null],
  };
  const captain = {
    input: 'hw:Captain,0,0',
    channel: 1,
    scenes: 4,
    entries: [secondRig, null, null, null, null, null],
  };
  const extra = [{ input: captain.input, channel: captain.channel }];
  const rigs = [firstRig, secondRig].map((id, i) => ({
    id,
    revision: String(i + 1).repeat(64),
  }));
  await page.route('**/api/v1/presets/keep-ready', (route) =>
    route.fulfill({
      json: { revisions: rigs.map((r) => r.revision), entries: rigs },
    }),
  );
  const seed = await request.post(url, {
    data: {
      expected_revision: revision,
      input: chocolate.input,
      channel: chocolate.channel,
      entries: [],
      extra_inputs: extra,
      bank_profiles: [chocolate, captain],
    },
  });
  expect(seed.ok(), await seed.text()).toBe(true);
  try {
    await page.goto('/#settings/midi');
    const open = page.getByRole('button', { name: /Gapless Bank programs/ });
    await open.click();
    const mode = (input: string) =>
      page.getByRole('radiogroup', { name: `Scene mode for ${input}` });
    const manual = (input: string) =>
      mode(input).getByRole('radio', { name: 'Manual' });
    const auto = mode(chocolate.input).getByRole('radio', {
      name: 'Auto Scene',
    });
    const controller = page.getByRole('group', {
      name: chocolate.input,
      exact: true,
    });
    const save = controller.getByRole('button', {
      name: 'Save program layout',
    });
    const pages = controller.getByRole('combobox', { name: 'Rig pages' });
    const assignment = (name: string) =>
      controller.getByRole('combobox', { name, exact: true });
    const page01 = assignment('01 · A · Program 1');
    const page02 = assignment('02 · A · Program 5');
    const page03 = assignment('03 · A · Program 9');
    await expect(manual(chocolate.input)).toBeChecked();
    await expect(manual(captain.input)).toBeChecked();
    await expect(page01).toHaveCount(0);
    await expect(page02).toHaveValue(firstRig);
    await page
      .getByRole('button', { name: `About Auto Scene for ${chocolate.input}` })
      .click();
    const help = page.getByRole('dialog', {
      name: `Auto Scene for ${chocolate.input}`,
    });
    await expect(help).toContainText(
      'Manual uses page 01 for scenes and starts rigs on page 02.',
    );
    await expect(help).toContainText('Auto Scene starts rigs on page 01.');
    await expect(help).toContainText(
      'Press the same switch again to return to rigs.',
    );
    await expect(help).toContainText(
      'Changing pages also returns the rig switches to normal.',
    );
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
    await expect(save).toBeDisabled();
    await auto.check();
    await expect(save).toBeEnabled();
    await expect(manual(captain.input)).toBeChecked();
    await expect(pages).toHaveValue('1');
    await expect(page01).toHaveValue(firstRig);
    await expect(page02).toHaveCount(0);
    await pages.selectOption('2');
    await page02.selectOption(secondRig);
    const expanded = {
      ...chocolate,
      entries: [...chocolate.entries, secondRig, null, null, null],
    };
    expect((await read()).bank_profiles).toEqual([chocolate, captain]);
    await save.click();
    await expect
      .poll(async () => (await read()).bank_profiles)
      .toEqual(
        expect.arrayContaining([
          { ...expanded, scenes: 0, auto_scene: true },
          captain,
        ]),
      );
    await page.reload();
    await open.click();
    await expect(auto).toBeChecked();
    await expect(manual(captain.input)).toBeChecked();
    await expect(pages).toHaveValue('2');
    await expect(page01).toHaveValue(firstRig);
    await expect(page02).toHaveValue(secondRig);
    await expect(page03).toHaveCount(0);
    await manual(chocolate.input).check();
    await expect(page01).toHaveCount(0);
    await expect(page02).toHaveValue(firstRig);
    await expect(page03).toHaveValue(secondRig);
    await save.click();
    await expect
      .poll(async () => (await read()).bank_profiles)
      .toEqual(expect.arrayContaining([expanded, captain]));
    expect((await read()).extra_inputs).toEqual(extra);
  } finally {
    const restore = await request.post(url, {
      data: {
        ...original,
        bank_profiles: original.bank_profiles ?? [],
        expected_revision: (await read()).revision,
      },
    });
    expect(restore.ok(), await restore.text()).toBe(true);
  }
});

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

test('a custom ten-program controller can repair its assignments without changing a second input', async ({
  page,
}) => {
  const rigs = Array.from({ length: 6 }, (_, i) => ({
    id: String(i + 1).repeat(64),
    revision: 'abcdef'[i]!.repeat(64),
  }));
  const primary = {
    input: 'hw:SINCO,0,0',
    channel: 1,
    chocolate: true,
    scenes: 4,
    entries: rigs.slice(0, 4).map((r) => r.id),
  };
  const custom = {
    input: 'hw:Captain,0,0',
    channel: 1,
    scenes: 4,
    entries: ['9'.repeat(64), null, null, null, null, null],
  };
  let map: MidiMap = {
    revision: 'initial',
    input: primary.input,
    channel: 1,
    entries: [],
    extra_inputs: [{ input: custom.input, channel: 1 }],
    bank_profiles: [primary, custom],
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
  await page.route('**/api/v1/presets/keep-ready', async (route) => {
    await route.fulfill({
      json: { revisions: rigs.map((r) => r.revision), entries: rigs },
    });
  });
  await page.goto('/#settings/midi');
  await page.getByRole('button', { name: /Gapless Bank programs/ }).click();
  const target = page
    .locator('fieldset')
    .filter({ has: page.getByRole('combobox', { name: /^Program 10/ }) })
    .last();
  await target.getByRole('button', { name: 'Match bank order' }).click();
  await expect(
    target.getByRole('combobox', { name: /^Program 10/ }),
  ).toHaveValue(rigs[5]!.id);
  await target.getByRole('button', { name: 'Save program layout' }).click();
  await expect
    .poll(
      () => map.bank_profiles?.find((p) => p.input === custom.input)?.entries,
    )
    .toEqual(rigs.map((r) => r.id));
  expect(map.bank_profiles?.find((p) => p.input === primary.input)).toEqual(
    primary,
  );
});
