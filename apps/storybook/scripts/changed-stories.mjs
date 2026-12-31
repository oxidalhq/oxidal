// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Run the story tests and the layout check for the screens that a push
// changes. The pre-push hook gives the commit already on GitHub. Once a week, CI
// checks every story on every device. `--list` only names the story files.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Enough for a screen and its parts. More would take too long in every mode.
const MOST_LAYOUT_STORIES = 200;
const app = fileURLToPath(new URL('..', import.meta.url));
const root = resolve(app, '../..');
const ui = join(root, 'packages/ui/src');

function git(...args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}
function known(commit) {
  try {
    return commit && !/^0+$/.test(commit) && git('merge-base', 'HEAD', commit);
  } catch {
    return '';
  }
}
const base =
  known(process.argv.slice(2).find((arg) => !arg.startsWith('--'))) ||
  known('origin/main');
if (!base) throw new Error('Fetch origin/main first, to compare with it.');
const changed = new Set(
  git('diff', '--name-only', base, 'HEAD')
    .split('\n')
    .filter(Boolean)
    .map((file) => join(root, file)),
);

/** The source file a relative import points to. */
function source(from, specifier) {
  const path = resolve(dirname(from), specifier.split('?')[0]);
  return ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
    .map((end) => path + end)
    .find((file) => existsSync(file) && statSync(file).isFile());
}
const imports = new Map();
function importsOf(file) {
  if (!imports.has(file)) {
    const text = /\.tsx?$/.test(file) ? readFileSync(file, 'utf8') : '';
    imports.set(
      file,
      [...text.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)]
        .map(([, specifier]) => source(file, specifier))
        .filter(Boolean),
    );
  }
  return imports.get(file);
}
function usesChange(story) {
  const seen = new Set();
  const next = [story];
  while (next.length) {
    const file = next.pop();
    if (seen.has(file)) continue;
    if (changed.has(file)) return true;
    seen.add(file);
    next.push(...importsOf(file));
  }
  return false;
}

// Styles, fonts and Storybook's own setup reach every story.
const shared = [...changed].some(
  (file) =>
    file.startsWith(join(app, '.storybook')) ||
    file === join(app, 'vite.config.ts') ||
    (file.startsWith(ui) && !/\.tsx?$/.test(file) && !file.endsWith('.md')),
);
const files = [ui, join(app, 'baseline')]
  .flatMap((cwd) =>
    globSync('**/*.stories.{ts,tsx}', { cwd }).map((file) => join(cwd, file)),
  )
  .filter((file) => shared || usesChange(file))
  .map((file) => relative(root, file))
  .sort();
if (process.argv.includes('--list')) {
  console.log(files.join('\n'));
  process.exit(0);
}
if (!files.length) {
  console.log('No story uses the changed files.');
  process.exit(0);
}

function run(name, command, args, env = {}) {
  return new Promise((done) => {
    spawn(command, args, {
      cwd: app,
      stdio: 'inherit',
      env: { ...process.env, ...env },
    }).on('close', (code) => {
      if (code) {
        console.error(`${name} failed`);
        process.exitCode = 1;
      }
      done(!code);
    });
  });
}
console.log(`Checking ${files.length} story files that this push changes`);
// Vitest runs in the Storybook app, so it finds the app's own stories from there.
const tests = files.map((file) => relative(app, join(root, file)));
if (
  (await run('Story tests', 'pnpm', ['exec', 'vitest', 'run', ...tests])) &&
  (await run('Storybook build', 'pnpm', ['exec', 'storybook', 'build']))
) {
  const index = JSON.parse(
    readFileSync(join(app, 'storybook-static/index.json'), 'utf8'),
  );
  const count = Object.values(index.entries).filter(
    ({ type, importPath }) =>
      type === 'story' && files.includes(relative(root, join(app, importPath))),
  ).length;
  // A phone, a tablet and a computer. The weekly CI run checks every size. A
  // large change checks every story, but only in the default display mode.
  const large = count > MOST_LAYOUT_STORIES;
  await Promise.all(
    ['Z Fold 4 cover', 'BOOX portrait', 'Laptop'].map((device) =>
      run(
        `Layout on ${device}`,
        'node',
        [
          'scripts/layout.mjs',
          large ? '--quick' : `--files=${files.join(',')}`,
        ],
        { OXIDAL_LAYOUT_DEVICE: device },
      ),
    ),
  );
}
