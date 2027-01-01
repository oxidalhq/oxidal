#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Move `main` on GitHub only after GitHub's own checks pass.
 *
 * A Mac cannot run the Linux audio engine or every browser test, so a commit
 * that passes here can still fail there. This sends the commit to a temporary
 * check/ branch, waits for CI, then moves `main` to that same commit. If a
 * check fails, `main` stays as it is. Run it again to continue.
 *
 * @see docs/development.md
 */
import { spawnSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

import { root, run } from './process.mjs';

function read(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0)
    throw new Error(result.stderr || `${command} ${args.join(' ')} failed`);
  return result.stdout.trim();
}
const git = (...args) => read('git', args);

/** `main` may only move forward, to a commit that contains all of it. */
function requireForward(commit) {
  git('fetch', '--quiet', 'origin', 'main');
  const behind = git('rev-list', '--count', `${commit}..origin/main`);
  if (behind !== '0')
    throw new Error(
      `GitHub's main has ${behind} commits that this one does not. Merge origin/main first.`,
    );
}

/** The newest CI run of this commit on its check branch. */
function newestRun(branch, commit) {
  const [newest] = JSON.parse(
    read('gh', [
      ...['run', 'list', '--workflow', 'ci.yml', '--event', 'push'],
      ...['--branch', branch, '--commit', commit, '--limit', '1'],
      ...['--json', 'databaseId,url'],
    ]),
  );
  return newest;
}

if (git('status', '--porcelain'))
  throw new Error('Commit your changes first. Only commits are checked.');
const commit = git('rev-parse', 'HEAD');
requireForward(commit);
if (commit === git('rev-parse', 'origin/main')) {
  console.log("GitHub's main is already at this commit.");
  process.exit(0);
}

const branch = `check/${commit.slice(0, 12)}`;
if (!git('ls-remote', 'origin', `refs/heads/${branch}`)) {
  // Git connects before it runs the pre-push hook, and GitHub closes a
  // connection that stays quiet for some minutes. So run the hook first.
  const line = [
    commit,
    commit,
    'refs/heads/main',
    git('rev-parse', 'origin/main'),
  ];
  run('sh', ['.githooks/pre-push'], {
    input: `${line.join(' ')}\n`,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  run('git', [
    ...['push', '--no-verify', 'origin'],
    `${commit}:refs/heads/${branch}`,
  ]);
}

let found;
for (let tries = 0; !found && tries < 30; tries++) {
  found = newestRun(branch, commit);
  if (!found) await wait(4000);
}
if (!found) throw new Error('GitHub did not start the checks. Run this again.');
console.log(`Waiting for GitHub's checks: ${found.url}`);
for (;;) {
  let ci;
  try {
    ci = JSON.parse(
      read('gh', [
        ...['run', 'view', String(found.databaseId)],
        ...['--json', 'status,conclusion,jobs'],
      ]),
    );
  } catch (error) {
    // A short network fault must not end a long wait.
    console.log(`Could not ask GitHub, trying again: ${error.message.trim()}`);
  }
  // Say so at the first failed job. The others go on and may find more.
  const failed = (ci?.jobs ?? [])
    .filter((job) => job.conclusion === 'failure')
    .map((job) => job.name);
  const ended = ci?.status === 'completed';
  if (ended && ci.conclusion === 'success') break;
  if (failed.length || ended) {
    console.error(
      `main did not move. ${failed.length ? `Failed: ${failed.join(', ')}` : `The checks ended with "${ci.conclusion}".`}\n` +
        `Once the run ends, read the errors with: gh run view ${found.databaseId} --log-failed\n` +
        'After a fix, commit it and run pnpm push:main again.',
    );
    process.exit(1);
  }
  await wait(60_000);
}

requireForward(commit);
// The hook and CI have passed for this exact commit, so skip the hook here.
run('git', ['push', '--no-verify', 'origin', `${commit}:refs/heads/main`]);
run('git', ['push', '--no-verify', 'origin', '--delete', branch]);
console.log(`GitHub's main is now at ${commit.slice(0, 8)}.`);
