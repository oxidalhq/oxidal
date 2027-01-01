// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Layout check over the built Storybook: Focus and existing Classic screens and patterns
// at the widths the owner plays from, failing when the page or an element
// runs off the side of the screen. (Accessibility and interactions are
// covered by `pnpm test:stories`; this checks what they cannot: overflow.)
import AxeBuilder from '@axe-core/playwright';
import { chromium } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

import { journeys } from '../../../packages/ui/src/focus/experience.ts';
import { checkFocusRig } from './check-focus-rig.mjs';
import { checkFocusWorkflows } from './check-focus-workflows.mjs';

const WIDTHS = [
  ['Z Fold 4 cover', 344, 882],
  ['iPhone 16', 393, 852],
  ['iPhone XR', 414, 896],
  ['BOOX portrait', 768, 1024],
  ['Z Fold 4 open', 882, 1104],
  ['Laptop', 1280, 800],
];
// The four display modes (Settings › Display); Storybook switches them with
// the `display` global, which sets the page's data-display.
// `--quick` checks only the first one, for a large change before a push.
const quick = process.argv.includes('--quick');
const MODES = quick ? ['default'] : ['default', 'stage', 'sunlight', 'epaper'];
// Colour contrast is checked in each non-default mode on the device that
// uses it: phones outdoors and at night, the BOOX in e-paper.
const CONTRAST = quick
  ? []
  : [
      ['iPhone 16', 'stage'],
      ['iPhone 16', 'sunlight'],
      ['BOOX portrait', 'epaper'],
      ['Z Fold 4 cover', 'epaper'],
    ];
// These viewports scroll, pan or cut off their contents on purpose.
const SCROLLERS =
  '[data-slot=route],[data-slot=chain],[data-slot=chain-canvas],[data-slot=pan-zoom],[data-slot=tabs-list],[data-slot=filter-row],[data-slot=stem-mixer],[data-slot=scroll-area],[data-slot=sheet-viewer],[data-slot=setup-art],.orb-stage';

// CI runs each device in a separate job; local runs cover every device.
if (process.env.OXIDAL_SKIP_LAYOUT === '1') {
  console.log('Layout coverage runs in the separate CI layout jobs.');
  process.exit(0);
}
const selectedDevice = process.env.OXIDAL_LAYOUT_DEVICE;
if (selectedDevice && !WIDTHS.some(([name]) => name === selectedDevice))
  throw new Error(`Unknown layout device: ${selectedDevice}`);
const focusOnly = process.argv.includes('--focus');
const requestedStory = process.argv
  .slice(2)
  .find((arg) => arg.startsWith('--story='))
  ?.slice('--story='.length);
// Story files, relative to the repository. The pre-push hook names the ones
// that a push changes, and leaves the longer Focus workflows to CI.
const requestedFiles = process.argv
  .slice(2)
  .find((arg) => arg.startsWith('--files='))
  ?.slice('--files='.length)
  .split(',');
const root = resolve(
  process.argv.slice(2).find((arg) => !arg.startsWith('--')) ??
    'storybook-static',
);
if (!existsSync(join(root, 'index.json'))) {
  console.error(`No Storybook build at ${root}; run \`pnpm build\` first.`);
  process.exit(2);
}
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const file = join(root, path === '/' ? 'index.html' : path);
  try {
    const body = readFileSync(file);
    response.writeHead(200, {
      'content-type': types[extname(file)] ?? 'application/octet-stream',
    });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end();
  }
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const origin = `http://127.0.0.1:${server.address().port}`;
const index = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'));
// A working link must open the intended interface, even after moving a story.
for (const task of journeys) {
  for (const group of ['Focus', 'Classic', 'Shared']) {
    for (const { id } of task[group.toLowerCase()]) {
      const entry = index.entries[id];
      if (entry?.type !== 'story' || !entry.title.startsWith(group + '/'))
        throw new Error(`${task.name} needs a ${group} story at ${id}`);
    }
  }
}
const stories = Object.values(index.entries).filter(
  (e) =>
    (!requestedStory || e.id === requestedStory) &&
    (!requestedFiles ||
      requestedFiles.some((file) => e.importPath.endsWith(`/${file}`))) &&
    e.type === 'story' &&
    (e.title.startsWith('Focus/') ||
      (!focusOnly && /^(screens|patterns)-/.test(e.id))),
);
if (requestedFiles && !stories.length) {
  console.log('The changed stories have no layout check.');
  process.exit(0);
}
if (
  !stories.length ||
  (!requestedStory &&
    !requestedFiles &&
    !stories.some((story) => story.title.startsWith('Focus/')))
)
  throw new Error('Missing Focus stories');

// Dialog-only stories can mount their content in a portal outside the canvas.
const storyContent =
  '#storybook-root > *, [role="dialog"], [role="alertdialog"], [role="menu"]';
async function openStory(page, id, mode) {
  await page.goto(
    `${origin}/iframe.html?id=${id}&viewMode=story&globals=display:${mode}`,
    { waitUntil: focusOnly ? 'load' : 'networkidle' },
  );
  try {
    await page
      .locator(storyContent)
      .first()
      .waitFor({ state: 'attached', timeout: 10000 });
    if (focusOnly) {
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      });
    }
  } catch (error) {
    throw new Error(
      `Story ${id} did not render in ${mode}: ${await page.locator('body').innerText()}`,
      { cause: error },
    );
  }
}

// Regression: the blank space below the editor must still belong to the graph.
async function checkCanvas(page, width, height) {
  const panel = page.getByRole('region', { name: 'Block editor' });
  const block = page
    .getByRole('navigation', { name: 'Signal path' })
    .locator('[aria-pressed=true]');
  const canvas = await page.locator('[data-slot=chain-canvas]').boundingBox();
  const before = await block.boundingBox();
  const editor = await panel.boundingBox();
  if (!before || !editor || canvas?.width !== width || canvas.height !== height)
    return false;
  const x = Math.floor(width * 0.55);
  // Between the editor's last row and the bottom bar, whose buttons differ by width.
  const y = Math.floor(editor.y + editor.height + 75);
  if (y >= height - 80) return false;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 120, y - 12, { steps: 8 });
  await page.mouse.up();
  const after = await block.boundingBox();
  return (
    after &&
    Math.abs(after.x - before.x + 120) < 1 &&
    Math.abs(after.y - before.y + 12) < 1 &&
    JSON.stringify(editor) === JSON.stringify(await panel.boundingBox()) &&
    (await page.evaluate(() => !window.scrollX && !window.scrollY))
  );
}

const browser = await chromium.launch();
const failures = [];
try {
  if (!requestedFiles) await checkFocusRig(browser, origin);
} catch (error) {
  failures.push('Focus Rig interaction failed\n' + error.stack);
}
try {
  if (!requestedFiles) await checkFocusWorkflows(browser, origin);
} catch (error) {
  failures.push('Focus workflow failed\n' + error.stack);
}
for (const [device, width, height] of WIDTHS.filter(
  ([name]) => !selectedDevice || name === selectedDevice,
))
  for (const mode of MODES) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    for (const story of stories) {
      await openStory(page, story.id, mode);
      if (
        mode === 'default' &&
        width >= 680 &&
        story.id === 'rig-layouts-rig-focus--long-chain' &&
        !(await checkCanvas(page, width, height))
      ) {
        failures.push(
          device + ' · Cannot pan from below Echo with the editor fixed',
        );
      }
      if (story.id === 'focus-experience-workspace--restored-tone') {
        const logo = page
          .getByRole('navigation', { name: 'Signal path' })
          .getByRole('img', { name: 'TONE3000' });
        await logo.waitFor({ state: 'visible' });
        if (
          !(await logo.evaluate(async (mark) => {
            await mark.decode();
            return (
              [
                '/brand/credits/tone3000.svg',
                '/brand/credits/t3k.svg',
              ].includes(mark.getAttribute('src')) &&
              mark.naturalWidth > 0 &&
              getComputedStyle(mark).filter === 'none' &&
              (() => {
                // Whole-pixel width and height round a small mark too far.
                const box = mark.getBoundingClientRect();
                return (
                  Math.abs(
                    box.width / box.height -
                      mark.naturalWidth / mark.naturalHeight,
                  ) < 0.1
                );
              })()
            );
          }))
        )
          failures.push(
            device +
              ' · ' +
              mode +
              ' · Restored tone wordmark is missing or altered',
          );
      }
      const result = await page.evaluate((scrollers) => {
        const doc = document.documentElement;
        const over = [...document.querySelectorAll('#storybook-root *')]
          .filter((el) => {
            if (el.closest(scrollers)) return false;
            // An icon cuts off its own shapes; the icon itself is still checked.
            const icon = el.ownerSVGElement;
            if (icon && getComputedStyle(icon).overflowX !== 'visible')
              return false;
            const style = getComputedStyle(el);
            if (
              style.position === 'fixed' ||
              style.display === 'none' ||
              style.visibility === 'hidden'
            )
              return false;
            const box = el.getBoundingClientRect();
            return box.width > 0 && box.right > window.innerWidth + 1;
          })
          .slice(0, 3)
          .map(
            (el) =>
              `${el.getAttribute('data-slot') ?? el.tagName.toLowerCase()} (${Math.round(el.getBoundingClientRect().right)}px)`,
          );
        return { scroll: doc.scrollWidth - doc.clientWidth, over };
      }, SCROLLERS);
      if (result.scroll > 1 || result.over.length)
        failures.push(
          `${device} ${width}px · ${mode} · ${story.id}: page ${result.scroll}px wider; ${result.over.join(', ')}`,
        );
    }
    await context.close();
    console.log(
      `${device} (${width}px), ${mode}: checked ${stories.length} stories`,
    );
  }

for (const [device, mode] of CONTRAST.filter(
  ([name]) => !selectedDevice || name === selectedDevice,
)) {
  const [, width, height] = WIDTHS.find(([name]) => name === device);
  // Reduced motion: a colour that is still fading in fails a check it should pass.
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  for (const story of stories) {
    await openStory(page, story.id, mode);
    // Let Storybook's own accessibility pass complete before starting ours.
    await page.waitForLoadState('networkidle');
    const contrast = () =>
      new AxeBuilder({ page })
        .include('#storybook-root')
        .withRules(['color-contrast'])
        .analyze();
    const { violations } = await contrast().catch(async (error) => {
      if (!String(error).includes('Axe is already running')) throw error;
      await page.waitForFunction(() => !window.axe?._running);
      return contrast();
    });
    for (const v of violations)
      failures.push(
        `${device} · ${mode} · ${story.id}: contrast on ${v.nodes
          .slice(0, 2)
          .map((n) => n.target.join(' '))
          .join(', ')}`,
      );
  }
  await context.close();
  console.log(
    `${device}, ${mode}: contrast checked on ${stories.length} stories`,
  );
}
await browser.close();
server.close();
for (const failure of failures) console.log(`✗ ${failure}`);
console.log(
  failures.length
    ? `${failures.length} layout or contrast problems`
    : `No overflow in ${stories.length} stories at ${selectedDevice ?? `${WIDTHS.length} widths`} in ${MODES.length} display modes; ${CONTRAST.filter(([name]) => !selectedDevice || name === selectedDevice).length} contrast combinations passed`,
);
process.exit(failures.length ? 1 : 0);
