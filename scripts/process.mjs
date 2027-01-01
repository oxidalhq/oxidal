// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { spawnSync } from 'node:child_process';
import { delimiter, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
/** Use the pinned compiler even when Homebrew Rust precedes rustup on PATH.
 * @see docs/architecture.md
 */
export function rustEnv() {
  const compiler = spawnSync(
    'rustup',
    ['which', '--toolchain', '1.95.0', 'rustc'],
    { encoding: 'utf8' },
  );
  if (compiler.status !== 0)
    throw new Error('Install Rust 1.95.0 with rustup first.');
  const bin = dirname(compiler.stdout.trim());
  return {
    ...process.env,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    RUSTC: compiler.stdout.trim(),
    RUSTDOC: `${bin}/rustdoc`,
  };
}
/** The source commit, and whether uncommitted changes are included. Build
 * containers have no Git checkout, so they receive these values.
 * @see os/README.md
 */
export function buildIdentity() {
  const { OXIDAL_BUILD_COMMIT, OXIDAL_BUILD_MODIFIED, OXIDAL_RELEASE } =
    process.env;
  if (OXIDAL_BUILD_COMMIT && OXIDAL_BUILD_MODIFIED)
    return {
      OXIDAL_BUILD_COMMIT,
      OXIDAL_BUILD_MODIFIED,
      ...(OXIDAL_RELEASE ? { OXIDAL_RELEASE } : {}),
    };
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  // A release is tagged on GitHub, so this copy may not have its tag yet.
  // Offline, the newest tag here is used.
  spawnSync('git', ['fetch', '--tags', '--quiet'], {
    cwd: root,
    timeout: 10_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  const release = newestRelease(
    git('tag', '--list', 'v*', '--sort=-v:refname'),
  );
  return {
    OXIDAL_BUILD_COMMIT: git('rev-parse', 'HEAD'),
    OXIDAL_BUILD_MODIFIED: git('status', '--porcelain') ? '1' : '0',
    ...(release ? { OXIDAL_RELEASE: release } : {}),
  };
}

/** The newest release whose changes this checkout contains. A release raises
 * the version in a commit of its own, so `main` holds that commit's parent.
 * @see docs/development.md
 */
function newestRelease(tags) {
  const contains = (commit) =>
    spawnSync('git', ['merge-base', '--is-ancestor', commit, 'HEAD'], {
      cwd: root,
    }).status === 0;
  return tags
    .split('\n')
    .find((tag) => tag && (contains(tag) || contains(tag + '^')))
    ?.slice(1);
}
/** Run a reproducible local/CI command and preserve failures.
 * @see docs/architecture.md
 */
export function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(' ')} failed (${result.status})`);
}
