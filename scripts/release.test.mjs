// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { validateCommit } from './commits.mjs';
import { checkVersions, nextVersion } from './release.mjs';

test('release bump policy handles fixes, features and pre-1.0 breaking changes', () => {
  assert.equal(nextVersion('0.1.0', ['fix(core): repair routing']), '0.1.1');
  assert.equal(nextVersion('0.1.0', ['feat(ui): add mapping editor']), '0.2.0');
  assert.equal(
    nextVersion('0.1.0', ['feat(core)!: change command contract']),
    '0.2.0',
  );
  assert.equal(nextVersion('1.2.3', ['fix(core)!: change protocol']), '2.0.0');
  assert.equal(nextVersion('0.1.0', ['docs: explain local setup']), '0.1.0');
});
test('release metadata is consistent and generated titles fit the commit rule', () => {
  assert.match(checkVersions()['.'], /^\d+\.\d+\.\d+$/);
  for (const component of ['core', 'ui', 'os'])
    validateCommit(`chore(main): release ${component} 0.2.0`);
});

test('HTTPS notice inventory matches the locked versions and original files', () => {
  const base = new URL('../licenses/artwork-https/', import.meta.url);
  const manifest = JSON.parse(
    readFileSync(new URL('manifest.json', base), 'utf8'),
  );
  const lock = readFileSync(new URL('../Cargo.lock', import.meta.url), 'utf8');
  for (const [name, entry] of Object.entries(manifest)) {
    assert.ok(
      lock.includes(`name = "${name}"\nversion = "${entry.version}"`),
      `${name} notice needs review`,
    );
    for (const [path, digest] of Object.entries(entry.licenses)) {
      const bytes = readFileSync(
        new URL(`${name}-${entry.version}/${path}`, base),
      );
      assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
    }
  }
});

test('Symphonia notice matches the locked versions and the MPL-2.0 text', () => {
  const base = new URL('../licenses/symphonia/', import.meta.url);
  const manifest = JSON.parse(
    readFileSync(new URL('manifest.json', base), 'utf8'),
  );
  const lock = readFileSync(new URL('../Cargo.lock', import.meta.url), 'utf8');
  for (const [name, version] of Object.entries(manifest.crates))
    assert.ok(
      lock.includes(`name = "${name}"\nversion = "${version}"`),
      `${name} notice needs review`,
    );
  const text = readFileSync(new URL(manifest.license.file, base));
  assert.equal(
    createHash('sha256').update(text).digest('hex'),
    manifest.license.sha256,
  );
  const deny = readFileSync(new URL('../deny.toml', import.meta.url), 'utf8');
  for (const [name, version] of Object.entries(manifest.crates))
    assert.ok(
      deny.includes(
        `name = "${name}", version = "=${version}", allow = ["MPL-2.0"]`,
      ),
    );
});
