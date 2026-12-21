// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
export async function checkFocusWorkflows(browser, origin, allScenes = false) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  try {
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const story = async (id) => {
      await page.goto(
        origin +
          '/iframe.html?id=focus-experience-workspace--' +
          id +
          '&viewMode=story',
      );
      await page.locator('.rf-graph').waitFor();
    };
    const button = (name) =>
      page.getByRole('button', { name, exact: typeof name === 'string' });
    const click = (name) => button(name).click();
    const text = (name) => expect(page.getByText(name)).toBeVisible();
    const slider = (name) => page.getByRole('slider', { name, exact: true });
    const mix = (value) =>
      expect(slider('Mix')).toHaveAttribute('aria-valuenow', String(value));
    await story('live-show');
    await click('Edit scope · Solo only');
    await click('Keep scene edits');
    await slider('Mix').press('ArrowRight');
    await mix(29);
    await click('Next preset');
    await text(/Solo · Echo B · Mix 28 % → 29 %/);
    await click('Keep editing');
    await click('Undo');
    await mix(28);
    await click('Redo');
    await click('Next preset');
    await click('Save & open');
    await click('Previous preset');
    await mix(29);
    await click(/07.*Solo/);
    await click('Preview changes');
    await click(/02.*Verse$/);
    await text(/Echo B · Mix 29 % → 12 %/);
    await expect(page.locator('.rf-graph [data-preview]')).not.toHaveCount(0);
    await click('Recall Verse');
    await mix(12);
    await click(/02.*Verse$/);
    await click(/07.*Solo/);
    await mix(29);
    await click('Tools');
    await click('Soundcheck');
    await text('3 to check');
    await click('Close tools');
    await click('Tools');
    await click('Copy blocks');
    await click('Copy blocks');
    await click('Close tools');
    await click('Next preset');
    await click('Tools');
    await click('Copy blocks');
    await click(/^Paste after/);
    await expect(page.locator('.rf-path [data-block]')).not.toHaveCount(0);
    const count = await page.locator('.rf-path [data-block]').count();
    await click('Undo');
    await expect(page.locator('.rf-path [data-block]')).toHaveCount(count - 1);
    console.log(
      'Passed scope, cancel, undo, save, scene recall, stale readings and paste across presets',
    );
    await story('personal-controls');
    const pinned = slider('Echo B · Mix');
    await pinned.press('ArrowRight');
    await click(/07.*Solo/);
    await click(/02.*Verse$/);
    await expect(pinned).toHaveAttribute('aria-valuenow', '12');
    await click(/02.*Verse$/);
    await click(/07.*Solo/);
    await expect(pinned).toHaveAttribute('aria-valuenow', '29');
    await click(/Player and stems/);
    await click('Loop Solo · 16 s');
    await click('Close tools');
    await click('Tools');
    await click('Soundcheck');
    await click('Cue entry 09');
    await click(/Player and stems/);
    await expect(button('Guitar · Playing')).toBeVisible();
    await expect(button('Loop Verse · 16 s')).toBeVisible();
    await click('Close tools');
    await click('Tools');
    await click('Soundcheck');
    await click('Cue entry 08');
    await expect(pinned).toHaveAttribute('aria-valuenow', '29');
    await click(/Player and stems/);
    await expect(button('Guitar · Muted')).toBeVisible();
    console.log(
      'Passed pinned edits through scene recall and separate mixes for two set entries',
    );
    await story('switching-during-playback');
    await click('Next preset');
    await text('Midnight Run playing · Preparing Parallel amps');
    await expect(slider('Mix')).toHaveCount(0);
    await click('Skip to Ten amps');
    await click('Fail load');
    await text('Midnight Run playing · Ten amps unavailable');
    await click('Retry');
    await click('Confirm sound');
    await text('Ten amps playing · Loading graph');
    await click('Pause backing');
    await click('Mute');
    await click('Disconnect');
    await text('Connection lost · Sound unknown');
    await click('Reconnect · Confirm Ten amps');
    await expect(button('Choose preset · Ten amps')).toBeVisible();
    await expect(button('Play backing')).toBeVisible();
    await click('Next preset');
    await click('Confirm sound');
    await click('Show graph');
    await expect(button('Choose preset · Studio lead')).toBeVisible();
    console.log(
      'Passed superseded request, failure, retry, graph delay, mute, transport and reconnect',
    );
    await story('build-from-empty');
    await click(/Add a block between IN and OUT/i);
    await click(/^Amp or pedal/);
    await click('Download High gain lead');
    await text(/Download failed · Rig unchanged/);
    await click('Retry High gain lead');
    await page.getByLabel('Model for High gain lead').selectOption('1');
    await click('Add High gain lead');
    await expect(
      page.getByRole('region', { name: 'Block editor' }),
    ).toContainText('High gain lead · 2');
    await click('Swap NAM');
    await click(/Browse.*demo/);
    await page
      .getByRole('searchbox', { name: 'Find a capture or creator' })
      .fill('high gain');
    await click('Use High gain lead');
    await expect(
      page.getByRole('region', { name: 'Block editor' }),
    ).toContainText('High gain lead · 1');
    await click('Undo');
    await expect(
      page.getByRole('region', { name: 'Block editor' }),
    ).toContainText('High gain lead · 2');
    if (allScenes) {
      for (const [width, height] of [
        [1280, 800],
        [768, 1024],
        [344, 882],
      ]) {
        await page.setViewportSize({ width, height });
        await page.goto(
          origin +
            '/iframe.html?id=focus-experience-workspace--personal-controls&viewMode=story',
        );
        const mix = page.getByRole('slider', { name: 'Echo B · Mix' });
        await mix.press('ArrowRight');
        const recall = async (n) => {
          const trigger = page
            .getByRole('group', { name: 'Preset and scenes' })
            .getByRole('button', { name: /^[01][0-9]/ });
          await trigger.click();
          await page
            .getByRole('group', { name: 'Recall scene' })
            .getByRole('button', {
              name: new RegExp('^' + String(n + 1).padStart(2, '0')),
            })
            .click();
        };
        for (const [n, v] of [
          22, 12, 18, 24, 10, 16, 29, 40, 32, 46,
        ].entries()) {
          await recall(n);
          await expect(mix).toHaveAttribute('aria-valuenow', String(v));
          await expect(button('Pause backing')).toBeVisible();
        }
        await recall(6);
        await button('Undo').click();
        await expect(mix).toHaveAttribute('aria-valuenow', '28');
        await button('Edit scope · Solo only').click();
        await button('Edit whole preset').click();
        await mix.press('ArrowRight');
        for (let n = 0; n < 10; n++) {
          await recall(n);
          await expect(mix).toHaveAttribute('aria-valuenow', '29');
        }
        await button('Undo').click();
        await expect(mix).toHaveAttribute('aria-valuenow', '46');
        console.log(width, 'passed all ten scenes under both scopes plus undo');
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      'Passed sample download, retry, explicit model choice, reuse, swap and undo',
    );
  } finally {
    await page.close();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const browser = await chromium.launch();
  try {
    await checkFocusWorkflows(
      browser,
      process.argv.slice(2).find((arg) => arg !== '--all-scenes') ??
        'http://127.0.0.1:6121',
      process.argv.includes('--all-scenes'),
    );
  } finally {
    await browser.close();
  }
}
