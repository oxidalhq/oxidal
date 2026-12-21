// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { compile } from 'json-schema-to-typescript';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';

import { rustEnv } from './process.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const result = spawnSync(
  'rustup',
  [
    'run',
    '1.95.0',
    'cargo',
    'run',
    '--locked',
    '--quiet',
    '--manifest-path',
    'Cargo.toml',
    '--bin',
    'export-schema',
  ],
  { cwd: root, encoding: 'utf8', env: rustEnv() },
);
if (result.status !== 0) {
  process.stderr.write(result.stderr);
  process.exit(result.status ?? 1);
}
const schema = JSON.parse(result.stdout);
const types = await compile(schema, 'Contract', {
  bannerComment:
    '/* Generated from Rust. Run pnpm contract:generate; do not edit. */',
  additionalProperties: false,
  unknownAny: false,
});
const outputs = {
  'apps/web/src/generated/contract.schema.json': `${JSON.stringify(schema, null, 2)}\n`,
  'apps/web/src/generated/contract.ts': types,
};
for (const [path, content] of Object.entries(outputs)) {
  const absolute = new URL(`../${path}`, import.meta.url);
  const formatted = await format(content, {
    ...(await resolveConfig(absolute)),
    filepath: fileURLToPath(absolute),
  });
  if (process.argv.includes('--check')) {
    if ((await readFile(absolute, 'utf8').catch(() => '')) !== formatted) {
      throw new Error(`Contract drift: ${path}. Run pnpm contract:generate.`);
    }
  } else {
    await mkdir(new URL('.', absolute), { recursive: true });
    await writeFile(absolute, formatted);
  }
}
console.log(
  process.argv.includes('--check')
    ? 'Contract matches Rust.'
    : 'Contract generated from Rust.',
);
