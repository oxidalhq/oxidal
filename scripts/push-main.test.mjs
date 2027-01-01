// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('.', import.meta.url));

/** A repository with a remote, a hook that leaves a mark, and a pretend `gh`. */
function setUp(t, conclusion) {
  const dir = mkdtempSync(join(tmpdir(), 'oxidal-push-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const work = join(dir, 'work');
  const remote = join(dir, 'remote.git');
  const bin = join(dir, 'bin');
  for (const path of [join(work, 'scripts'), join(work, '.githooks'), bin])
    mkdirSync(path, { recursive: true });
  // A hook that runs this test sets GIT_DIR, which would name the real repository.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  env.PATH = `${bin}${delimiter}${env.PATH}`;
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
      { cwd: work, env, encoding: 'utf8', stdio: 'pipe' },
    ).trim();
  const commit = (name) => {
    writeFileSync(join(work, name), name);
    git('add', '.');
    git('commit', '--quiet', '-m', name);
    return git('rev-parse', 'HEAD');
  };
  execFileSync('git', ['init', '--quiet', '--bare', remote], { env });
  git('init', '--quiet', '-b', 'main');
  git('remote', 'add', 'origin', remote);
  for (const file of ['push-main.mjs', 'process.mjs'])
    copyFileSync(join(scripts, file), join(work, 'scripts', file));
  // The real hook compares with the commit on GitHub, the fourth word it reads.
  writeFileSync(
    join(work, '.githooks/pre-push'),
    `read -r _ _ _ pushed_to\necho "$pushed_to" >> '${join(dir, 'hook')}'\n` +
      `test ! -e '${join(dir, 'refuse')}'\n`,
  );
  const first = commit('first');
  git('push', '--quiet', 'origin', 'main');
  const jobs = [{ name: 'Audio engine', conclusion }];
  // A failed job counts at once, while the rest of the run goes on.
  const status = conclusion === 'success' ? 'completed' : 'in_progress';
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/sh\ncase "$2" in\n` +
      `list) echo '[{"databaseId":7,"url":"x"}]' ;;\n` +
      `view) echo '${JSON.stringify({ status, conclusion, jobs })}' ;;\n` +
      'esac\n',
  );
  chmodSync(join(bin, 'gh'), 0o755);
  return {
    first,
    commit,
    git,
    hookRuns: () =>
      existsSync(join(dir, 'hook'))
        ? readFileSync(join(dir, 'hook'), 'utf8')
        : '',
    refuse: () => writeFileSync(join(dir, 'refuse'), ''),
    remoteRefs: () => git('ls-remote', 'origin', 'refs/heads/*'),
    push: () =>
      spawnSync(process.execPath, ['scripts/push-main.mjs'], {
        cwd: work,
        env,
        encoding: 'utf8',
      }),
  };
}

test('main moves and the check branch goes once CI passes', (t) => {
  const repo = setUp(t, 'success');
  const second = repo.commit('second');
  const result = repo.push();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(repo.remoteRefs(), `${second}\trefs/heads/main`);
  assert.equal(repo.hookRuns(), `${repo.first}\n`);
});

test('nothing is sent when the pre-push hook fails', (t) => {
  const repo = setUp(t, 'success');
  repo.commit('second');
  repo.refuse();
  assert.notEqual(repo.push().status, 0);
  assert.equal(repo.remoteRefs(), `${repo.first}\trefs/heads/main`);
});

test('main stays when CI fails, and the check branch is kept', (t) => {
  const repo = setUp(t, 'failure');
  const second = repo.commit('second');
  const result = repo.push();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /main did not move. Failed: Audio engine/);
  assert.match(repo.remoteRefs(), new RegExp(`${repo.first}\trefs/heads/main`));
  assert.match(repo.remoteRefs(), new RegExp(`${second}\trefs/heads/check/`));
});

test('nothing is sent when main has commits that this one lacks', (t) => {
  const repo = setUp(t, 'success');
  const second = repo.commit('second');
  repo.git('push', '--quiet', 'origin', 'main');
  repo.git('reset', '--quiet', '--hard', repo.first);
  repo.commit('other');
  const result = repo.push();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Merge origin\/main first/);
  assert.equal(repo.remoteRefs(), `${second}\trefs/heads/main`);
});

test('uncommitted changes stop it', (t) => {
  const repo = setUp(t, 'success');
  repo.commit('second');
  repo.git('rm', '--quiet', '--cached', 'second');
  const result = repo.push();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Commit your changes first/);
});
