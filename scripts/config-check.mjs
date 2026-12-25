// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'yaml';

import { root } from './process.mjs';

const read = (path) => readFileSync(join(root, path), 'utf8');
const requirePolicy = (value, message) => {
  if (!value) throw new Error(message);
};
/** Require a full commit for every action from outside this repository. */
const checkPins = (file, steps = []) => {
  for (const { uses } of steps)
    requirePolicy(
      !uses ||
        /@[a-f0-9]{40}$/.test(uses) ||
        /^\.\/\.github\/actions\/[a-z-]+$/.test(uses),
      `${file}: immutable action pin required`,
    );
};
const node = read('.node-version').trim();
requirePolicy(process.versions.node === node, `Use pinned Node ${node}`);
requirePolicy(
  JSON.parse(read('package.json')).packageManager === 'pnpm@10.32.1',
  'pnpm pin drift',
);
requirePolicy(
  read('rust-toolchain.toml').includes('channel = "1.95.0"'),
  'Rust pin drift: update tooling and CI together',
);
for (const file of readdirSync(join(root, '.github/workflows'))) {
  const workflow = parse(read(`.github/workflows/${file}`));
  requirePolicy(
    !workflow.on?.pull_request_target,
    'Do not execute untrusted code with privileged PR workflows',
  );
  requirePolicy(
    isDeepStrictEqual(workflow.permissions, { contents: 'read' }),
    `${file}: start from read-only access`,
  );
  for (const [name, job] of Object.entries(workflow.jobs)) {
    // Only the job that publishes a release may change the repository.
    requirePolicy(
      !job.permissions || (file === 'ci.yml' && name === 'publish'),
      `${file}/${name}: only the publish job may ask for more access`,
    );
    // A job that calls another workflow takes the limits set there.
    if (job.uses) {
      requirePolicy(
        /^\.\/\.github\/workflows\/[a-z-]+\.yml$/.test(job.uses),
        `${file}/${name}: call workflows of this repository only`,
      );
      continue;
    }
    requirePolicy(
      job['timeout-minutes'] === 360,
      `${file}/${name}: set timeout-minutes to 360 (six hours)`,
    );
    checkPins(file, job.steps);
  }
}
for (const name of readdirSync(join(root, '.github/actions'))) {
  const file = `.github/actions/${name}/action.yml`;
  checkPins(file, parse(read(file)).runs.steps);
}
console.log('Toolchain and CI policy checks passed.');
