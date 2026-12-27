// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

// Run against an already running Storybook. Use real mouse events at fitted
// zoom so hit-testing, transforms, pointer capture and clipping are exercised.
export async function checkFocusRig(browser, origin) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(18000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(
    origin +
      '/iframe.html?id=focus-experience-workspace--live-show&viewMode=story',
  );
  const graph = page.getByRole('navigation', { name: 'Signal path' });
  const card = (id) => graph.locator('[data-block="' + id + '"] > button');
  const gap = (a, b) =>
    graph.getByRole('button', {
      name: 'Add a block between ' + a + ' and ' + b,
      exact: true,
    });
  const undo = () =>
    page.getByRole('button', { name: 'Undo', exact: true }).click();
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
  async function waitForZoom(locator) {
    await settle();
    await locator.evaluate(async (el) => {
      const animations = [];
      for (let node = el; node; node = node.parentElement)
        animations.push(
          ...node
            .getAnimations()
            .filter((a) => a.transitionProperty === 'transform'),
        );
      await Promise.allSettled(animations.map((a) => a.finished));
    });
  }
  async function point(locator, fraction = 0.5) {
    const box = await locator.boundingBox();
    assert.ok(box);
    return [box.x + box.width * fraction, box.y + box.height / 2];
  }
  async function drag(from, [x, y], cancel = false, during) {
    // On the Map the handle is in a bar that shows on hover. Tree has no bar.
    const node = from.locator('xpath=ancestor::*[@data-slot="chain-node"]');
    if ((await from.getAttribute('data-reorder')) && (await node.count())) {
      await node.hover();
      await settle();
    }
    assert.ok(
      await from.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        );
      }),
      'drag source must be reachable',
    );
    await page.mouse.move(...(await point(from)));
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 12 });
    if (during) {
      await settle();
      await during();
    }
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
    await settle();
  }
  const grip = (block) => block.locator('..').locator('[data-reorder]');
  const fly = card('drive');
  await fly.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await settle();
  await expect(card('nam-A').locator('.rf-maker')).toHaveText('NAM A2 · Full');
  // A capture without a known size says nothing about it.
  await expect(card('nam-B')).toBeVisible();
  await expect(card('nam-B').locator('.rf-maker')).toHaveCount(0);
  const midi = page.getByRole('button', { name: 'MIDI STD 10', exact: true });
  const midiText = midi.locator('[data-figure-backdrop] text').last();
  await expect(midiText).toHaveCSS('paint-order', 'stroke');
  const fit = page.getByRole('button', { name: /Fit rig/ });
  // Use the overview for the drags between distant branches.
  await fit.click();
  await settle();
  const readWires = () =>
    graph
      .locator('path[data-edge-from]')
      .evaluateAll((paths) =>
        paths.map((path) => [
          path.getAttribute('data-edge-from'),
          path.getAttribute('data-edge-to'),
          path.getAttribute('d'),
        ]),
      );
  for (const name of [
    'IN · Input levels',
    'OUT · Output levels',
    'Split junction',
    'Merge junction',
  ]) {
    await expect(
      graph.getByRole('button', { name, exact: true }).first(),
    ).toHaveCSS('border-top-width', '1px');
  }
  for (const name of ['Split junction', 'Merge junction']) {
    const junction = graph.getByRole('button', { name, exact: true }).first();
    const start = await point(junction);
    const before = await readWires();
    await drag(junction, [start[0] + 28, start[1] + 31]);
    assert.ok(
      Math.abs((await point(junction))[1] - start[1] - 31) < 2,
      name + ' should follow the pointer',
    );
    const after = await readWires();
    assert.notDeepEqual(after, before, 'Wires should follow ' + name);
    assert.deepEqual(
      after.map((wire) => wire.slice(0, 2)),
      before.map((wire) => wire.slice(0, 2)),
      'Dragging ' + name + ' must preserve signal order',
    );
    await drag(junction, start);
  }
  const start = await point(fly);
  const [x, y] = start;
  // Leave space for the edge meters and the floating block editor.
  const editor = await page.locator('.rf-floating').first().boundingBox();
  const free = [Math.min(x - 136, editor.x - 50), y + 148];
  const svg = graph
    .locator('[data-slot=chain-canvas] svg')
    .filter({ has: page.locator('marker') })
    .first();
  async function checkWires() {
    const block = await fly.boundingBox();
    assert.ok(block);
    const result = await svg.evaluate((el, block) => {
      const box = el.getBoundingClientRect();
      const paths = Array.from(el.querySelectorAll('path[marker-end]'));
      const beyond = paths.filter(
        (p) => p.getBoundingClientRect().bottom > box.bottom + 4,
      );
      function connected(p, input) {
        const end = p
          .getPointAtLength(input ? p.getTotalLength() : 0)
          .matrixTransform(p.getScreenCTM());
        const x = input ? block.x : block.x + block.width;
        const y = block.y + block.height / 2;
        const css = getComputedStyle(p);
        const id = p.getAttribute('marker-end').split('#')[1].split(')')[0];
        return (
          Math.hypot(end.x - x, end.y - y) < 3 &&
          css.markerEnd !== 'none' &&
          css.strokeDasharray !== 'none' &&
          !!document.getElementById(id)?.querySelector('path')
        );
      }
      return {
        overflow: getComputedStyle(el).overflow,
        input: beyond.some((p) => connected(p, true)),
        output: beyond.some((p) => connected(p, false)),
      };
    }, block);
    assert.deepEqual(
      result,
      { overflow: 'visible', input: true, output: true },
      'Both dashed cables need arrowheads and must meet the displaced card',
    );
  }
  await drag(fly, free, false, checkWires);
  await checkWires();
  assert.ok(
    Math.abs((await point(fly))[1] - free[1]) < 2,
    'blank drop must move the block',
  );
  await gap('Compressor', 'LittleFly').waitFor();
  const unsaved = page.getByRole('status', { name: 'Unsaved preset changes' });
  await expect(unsaved).toHaveCount(0);
  const insertion = await point(gap('Open 2×12 A', 'Echo A'));
  const noRoute = async () => {
    assert.equal(await graph.locator('[data-drop-preview]').count(), 0);
    await gap('Compressor', 'LittleFly').waitFor();
  };
  // Crossing or landing on another card or a + with the body only changes position.
  await drag(fly, await point(card('echo-A')), true, noRoute);
  await drag(fly, insertion, false, noRoute);
  await gap('Compressor', 'LittleFly').waitFor();
  assert.ok(Math.abs((await point(fly))[0] - insertion[0]) < 2);
  await drag(fly, free);
  await drag(grip(fly), [free[0] + 60, free[1] + 30]);
  assert.ok(
    Math.abs((await point(fly))[0] - free[0]) < 2,
    'grip dropped on empty space cancels',
  );
  await drag(grip(fly), insertion, true);
  assert.ok(
    Math.abs((await point(fly))[1] - free[1]) < 2,
    'Escape must cancel the drop',
  );
  await gap('Compressor', 'LittleFly').waitFor();
  await fly.click();
  await fit.click();
  await settle();
  const placed = await fly.boundingBox();
  const panel = await page.locator('.rf-floating').first().boundingBox();
  assert.ok(
    placed.y + placed.height < panel.y,
    'Fit must include the displaced block above the controls',
  );
  await drag(grip(fly), await point(gap('Open 2×12 A', 'Echo A')));
  await gap('Open 2×12 A', 'LittleFly').waitFor();
  await gap('LittleFly', 'Echo A').waitFor();
  await expect(unsaved).toBeVisible();
  await undo();
  await expect(unsaved).toHaveCount(0);
  await gap('Compressor', 'LittleFly').waitFor();
  await settle();
  const echoPosition = await point(card('echo-B'));
  const echoWires = await readWires();
  const destination = await point(card('echo-A'), 0.25);
  await drag(grip(card('echo-B')), destination, false, async () => {
    const ghost = graph.locator('[data-slot="chain-drag-preview"]');
    await expect(ghost).toContainText('Echo B');
    await expect(ghost).toContainText('Release to move here');
    assert.deepEqual(await point(card('echo-B')), echoPosition);
    assert.deepEqual(await readWires(), echoWires);
    assert.equal(await graph.locator('path[data-drop-preview]').count(), 1);
  });
  await expect(graph.locator('[data-slot="chain-drag-preview"]')).toHaveCount(
    0,
  );
  await gap('Open 2×12 A', 'Echo B').waitFor();
  await gap('Echo B', 'Echo A').waitFor();
  await undo();
  await gap('Brit 4×12 B', 'Echo B').waitFor();
  await settle();
  await fit.click();
  const fitScale = await fit.getAttribute('title');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(fit).not.toHaveAttribute('title', fitScale);
  const chosenScale = await fit.getAttribute('title');
  await card('echo-A').click();
  await expect(fit).toHaveAttribute('title', chosenScale);
  await card('echo-B').click();
  await expect(fit).toHaveAttribute('title', chosenScale);
  const handle = page.getByRole('slider', {
    name: 'Time and feedback',
    exact: true,
  });
  const value = (name) =>
    page
      .getByRole('slider', { name, exact: true })
      .getAttribute('aria-valuenow');
  const changes = () => Promise.all([value('Time'), value('Feedback')]);
  const original = await changes();
  const [hx, hy] = await point(handle);
  await drag(handle, [hx - 36, hy - 18]);
  const next = await changes();
  assert.ok(
    next.every((v, i) => v !== original[i]),
    'both axes must change together',
  );
  await undo();
  assert.deepEqual(await changes(), original);
  const button = (name) => page.getByRole('button', { name, exact: true });
  // The hover bar on the canvas has a Delete with the same name.
  const deleteInPanel = (name) =>
    page.locator('button[data-variant][aria-label="Delete ' + name + '"]');
  await button('Routing').click();
  await button('Path above').click();
  await gap('Echo B', 'Echo A').waitFor();
  await undo();
  await gap('Brit 4×12 B', 'Echo B').waitFor();
  await fly.press('Alt+ArrowRight');
  await graph
    .getByRole('button', { name: /Add a block between LittleFly and Plexi/ })
    .waitFor();
  await button('Routing').click();
  await button('Move left').click();
  await gap('Compressor', 'LittleFly').waitFor();
  // The zoom test left the first card under the interactive meter labels.
  // Fit the entire chain before testing pointer access to every editor.
  await fit.click();
  await waitForZoom(card('gate'));
  for (const [id, label] of [
    ['gate', 'Graph · Threshold'],
    ['comp', 'Graph · Threshold'],
    ['drive', 'Graph · Volume'],
    ['nam-B', 'Graph · Input'],
    ['eq', 'Graph · Mid'],
    ['motion', 'Rate and depth'],
    ['bloom', 'Decay and mix'],
  ]) {
    await card(id).click();
    const control = page.getByRole('slider', { name: label, exact: true });
    const original = await control.getAttribute('aria-valuetext');
    await control.press('ArrowUp');
    assert.notEqual(
      await control.getAttribute('aria-valuetext'),
      original,
      label,
    );
    await undo();
    assert.equal(await control.getAttribute('aria-valuetext'), original, label);
  }
  await card('cab-B').click();
  const band = page.getByRole('button', { name: /^EQ band / }).first();
  const saved = await band.getAttribute('aria-label');
  await band.press('ArrowUp');
  assert.notEqual(await band.getAttribute('aria-label'), saved);
  await undo();
  assert.equal(await band.getAttribute('aria-label'), saved);
  // Open the controls via the same monitoring targets a player sees.
  await button(/^CPU \d+%/).click();
  await page.getByRole('region', { name: 'Diagnostics' }).waitFor();
  await page.getByText('CPU cores').first().waitFor();
  await button('Close tools').click();
  await button('Mute').click();
  await button(/Output Muted/).waitFor();
  await button('Mute').click();
  await button('Output −6.4 dBFS').waitFor();
  await card('echo-B').click();
  await button(/Mode Digital/).click();
  const echoPanel = page.getByRole('region', {
    name: 'Oxidal Echo (Stereo) controls',
  });
  const mode = echoPanel.getByRole('combobox', { name: 'Mode' });
  const timeInput = echoPanel.getByRole('slider', {
    name: 'Time',
    exact: true,
  });
  assert.equal(await timeInput.getAttribute('aria-valuemax'), '4000');
  await mode.click();
  await page.getByRole('option', { name: 'Tape', exact: true }).click();
  await button('Close tools').click();
  await button(/Mode Tape/).waitFor();
  await undo();
  await button(/Mode Digital/).waitFor();
  await deleteInPanel('Echo B').click();
  await button('Cancel').click();
  await gap('Brit 4×12 B', 'Echo B').waitFor();
  await deleteInPanel('Echo B').click();
  await button('Delete').click();
  await card('echo-B').waitFor({ state: 'detached' });
  await undo();
  await gap('Brit 4×12 B', 'Echo B').waitFor();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(
    origin +
      '/iframe.html?id=focus-experience-workspace--pinned-amp-and-cab&viewMode=story',
  );
  await page.getByRole('slider', { name: 'Level', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Undo', disabled: true }).waitFor();
  await settle();
  const editors = await page
    .locator('.rf-floating')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  assert.equal(editors.length, 2);
  for (const id of ['nam-A', 'cab-A']) {
    const box = await card(id).boundingBox();
    assert.ok(
      box.y + box.height < Math.min(...editors),
      'pinned form must leave its block visible',
    );
  }
  const amp = card('nam-A');
  const cab = card('cab-A');
  const spacing = async () => (await point(cab))[0] - (await point(amp))[0];
  await amp.press('Alt+ArrowRight');
  await gap('Open 2×12', 'Tweed 57').waitFor();
  await expect
    .poll(spacing, { message: 'Alt+Right must swap the two blocks' })
    .toBeLessThan(0);
  await undo();
  await expect
    .poll(spacing, { message: 'Undo must restore the original block order' })
    .toBeGreaterThan(0);
  await cab.click();
  await page.locator('.rf-floating').nth(1).waitFor();
  const input = graph.locator('[data-endpoint=in]');
  const output = graph.locator('[data-endpoint=out]');
  const initial = await spacing();
  const [ix, iy] = await point(input);
  const [ox, oy] = await point(output);
  await drag(input, [ix - 96, iy]);
  assert.ok(
    (await spacing()) > initial + 30,
    'dragging guitar should distribute space',
  );
  assert.ok(
    Math.abs((await point(output))[0] - ox) < 1,
    'speaker must stay fixed',
  );
  await drag(output, [ox + 84, oy]);
  assert.ok(
    (await spacing()) > initial + 56,
    'dragging speaker should distribute space',
  );
  const stretchedScale = await fit.getAttribute('title');
  await button('Tidy graph').click();
  await settle();
  await expect(fit).toHaveAttribute('title', stretchedScale);
  assert.ok(
    Math.abs((await spacing()) - initial) < 1,
    'Tidy must restore spacing',
  );
  await button('Show tree').click();
  const treeRoute = page.locator('[data-slot=route]').first();
  await treeRoute.waitFor();
  await settle();
  await expect(fit).toHaveAttribute('title', stretchedScale);
  const treeAmp = treeRoute.locator('[data-block="nam-A"]');
  const treeCab = treeRoute.locator('[data-block="cab-A"]');
  await waitForZoom(treeAmp);
  const [ax, ay] = await point(treeAmp);
  await drag(treeAmp, [ax - 45, ay + 8]);
  await expect
    .poll(async () => Math.abs((await point(treeAmp))[0] - ax + 45), {
      message: 'Tree body pans the drawing',
    })
    .toBeLessThan(2);
  assert.ok((await point(treeAmp))[0] < (await point(treeCab))[0]);
  await drag(grip(treeAmp), await point(treeCab, 0.75), true);
  assert.ok((await point(treeAmp))[0] < (await point(treeCab))[0]);
  await drag(grip(treeAmp), await point(treeCab, 0.75));
  await settle();
  assert.ok(
    (await point(treeAmp))[0] > (await point(treeCab))[0],
    'Tree grip changes signal order',
  );
  await undo();
  await settle();
  await button('Show map').click();
  await gap('Tweed 57', 'Open 2×12').waitFor();
  await expect(fit).toHaveAttribute('title', stretchedScale);
  assert.equal(await page.locator('.rf-floating').count(), 2);
  // A visible label is insufficient if a floating panel captures its touches.
  for (const [width, height] of [
    [344, 882],
    [393, 852],
    [768, 1024],
    [882, 1104],
    [844, 390],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(
      origin +
        '/iframe.html?id=focus-experience-workspace--live-show&viewMode=story',
    );
    await deleteInPanel('Echo B').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await settle();
    const covered = await page.evaluate(() => {
      const selectors = [
        '.rf-monitor-lanes button',
        '.rf-monitor-strip button',
        '.rf-actions .rf-delete',
        '[aria-label="Graph view"] button',
        '[aria-label="Backing track"] button',
        '.rf-chart button',
      ];
      return Array.from(document.querySelectorAll(selectors.join(',')))
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          if (!rect.width) return false;
          return !el.contains(
            document.elementFromPoint(
              rect.x + rect.width / 2,
              rect.y + rect.height / 2,
            ),
          );
        })
        .map((el) => el.ariaLabel || el.title || el.textContent);
    });
    assert.deepEqual(covered, [], width + ' × ' + height + ' covered controls');
    if (width === 344) {
      await deleteInPanel('Echo B').click();
      await button('Cancel').click();
    }
    {
      await waitForZoom(card('echo-B'));
      const map = await card('echo-B').boundingBox();
      const wide = width >= 680 && height > 560;
      assert.ok(map.width >= (wide ? 160 : 140), width + ' opening width');
      if (wide) {
        const logo = await card('nam-A')
          .getByRole('img', { name: 'TONE3000' })
          .boundingBox();
        assert.ok(logo.width < map.width * 0.75, 'TONE3000 needs clear space');
      }
      await button('Show tree').click();
      const chosen = page.locator(
        '[data-slot=route] [data-block="echo-B"][data-selected]',
      );
      await chosen.waitFor();
      await settle();
      // The Tree fits to the canvas on its first size report; wait for it.
      let tree = await chosen.boundingBox();
      for (
        let tries = 0;
        tries < 20 && Math.abs(tree.width - map.width) >= 1;
        tries++
      ) {
        await page.waitForTimeout(50);
        tree = await chosen.boundingBox();
      }
      assert.ok(
        Math.abs(tree.width - map.width) < 1 &&
          Math.abs(tree.height - map.height) < 1,
        `${width} Map and Tree card sizes must match: map ${map.width}×${map.height}, tree ${tree.width}×${tree.height}`,
      );
      assert.ok(
        await chosen.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.height >= 90 &&
            el.contains(
              document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
            )
          );
        }),
        width + ' tree opens with the selected block readable and reachable',
      );
      await fit.click();
      await settle();
      // Wait for the zoom transition before measuring the fitted route.
      await waitForZoom(chosen);
      const bounds = await page
        .locator('[data-slot=route]')
        .first()
        .boundingBox();
      assert.ok(
        bounds.width <= width + 1 && bounds.height <= height + 1,
        `Tree Fit shows the entire route at ${width} × ${height}, got ${bounds.width} × ${bounds.height}`,
      );
      const fitted = await chosen.boundingBox();
      await button('Show map').click();
      await card('echo-B').waitFor();
      await settle();
      await expect
        .poll(
          async () => {
            const back = await card('echo-B').boundingBox();
            return Math.max(
              Math.abs(back.width - fitted.width),
              Math.abs(back.height - fitted.height),
            );
          },
          { message: width + ' Map keeps the Tree zoom' },
        )
        .toBeLessThan(1);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    origin +
      '/iframe.html?id=focus-experience-workspace--capture-artwork&viewMode=story',
  );
  const art = page.getByRole('button', { name: /Show pictures of AC30 swell/ });
  await art.waitFor();
  const image = art.locator('img');
  await image.evaluate((el) => el.decode());
  assert.ok((await image.boundingBox()).width >= 90);
  await art.click();
  const gallery = page.getByRole('dialog', { name: 'AC30 swell' });
  await gallery.getByRole('img', { name: /picture 1 of 2/ }).waitFor();
  await button('Picture 2').click();
  await gallery.getByRole('img', { name: /picture 2 of 2/ }).waitFor();
  await page.keyboard.press('Escape');
  await gallery.waitFor({ state: 'hidden' });
  await button(/NAM size A2 · Lite/i).click();
  await page.getByRole('region', { name: 'Preset settings' }).waitFor();
  await button('Close tools').click();
  await button(/Creator @jane.capture/i).click();
  await page.getByRole('region', { name: 'Tone details' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'Passed split and merge positioning, separate grip and body gestures, free placement, extended arrows, Escape, cable insertion, cross-lane card drop, two-axis edit, keyboard and button moves through a split, tone graphs, Fit, Undo, pinned editors, meters, Delete, stretch, Tidy, Tree, LV2 mode, capture gallery and side shortcuts',
  );
  await page.close();
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const browser = await chromium.launch();
  try {
    await checkFocusRig(browser, process.argv[2] ?? 'http://127.0.0.1:6121');
  } finally {
    await browser.close();
  }
}
