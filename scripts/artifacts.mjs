// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { root, run, rustEnv } from './process.mjs';
import { checkVersions } from './release.mjs';

const git = (...args) => {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
};
// @see docs/architecture.md
const versions = checkVersions();
const buildEnv = rustEnv();
const appliance = process.argv.includes('--appliance');
if (appliance && git('status', '--porcelain'))
  throw new Error(
    'Commit and clean the source tree before building an appliance bundle.',
  );
if (appliance && process.platform !== 'linux')
  throw new Error('Appliance bundles require a native Linux build host.');
if (appliance) {
  run('python3', ['native/tone3000/build.py'], { env: buildEnv });
  buildEnv.OXIDAL_TONE3000_LIB_DIR ??= join(
    root,
    '.local/tone3000/build-linux',
  );
  buildEnv.OXIDAL_TONE3000_RELOCATABLE = '1';
}
// Encoded flags support spaces in checkout paths without shell interpretation.
if (buildEnv.RUSTFLAGS && !buildEnv.CARGO_ENCODED_RUSTFLAGS)
  throw new Error(
    'Use CARGO_ENCODED_RUSTFLAGS for custom artifact build flags.',
  );
buildEnv.CARGO_ENCODED_RUSTFLAGS = [
  ...(buildEnv.CARGO_ENCODED_RUSTFLAGS?.split('\x1f') ?? []),
  '--remap-path-prefix',
  `${homedir()}=/build/user`,
  '--remap-path-prefix',
  `${root}=/build/oxidal`,
].join('\x1f');
run(
  'cargo',
  [
    'build',
    '--locked',
    '--release',
    '--manifest-path',
    'Cargo.toml',
    ...(appliance
      ? [
          '--workspace',
          '--bins',
          '--features',
          'oxidal-api/alsa,oxidal-tone3000/audio-worker,oxidal-lv2/worker,oxidal-engine/worker',
        ]
      : [
          '--bin',
          'oxidald',
          ...(process.platform === 'linux'
            ? ['--features', 'oxidal-api/alsa']
            : []),
        ]),
  ],
  { env: buildEnv },
);
run('pnpm', ['--dir', 'apps/web', 'build']);
const target = `${process.platform}-${process.arch}`;
const output =
  process.env.OXIDAL_ARTIFACT_DIR ?? join(root, '.local/artifacts');
mkdirSync(output, { recursive: true });
const name = `oxidal-${target}${appliance ? '-appliance' : ''}`;
const staging = join(output, name);
rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
for (const file of ['LICENSE', 'NOTICE', 'THIRD_PARTY.md'])
  copyFileSync(join(root, file), join(staging, file));
const binaries = appliance
  ? [
      'oxidald',
      'oxidal-device-service',
      'oxidal-debug-service',
      'oxidal-terminal-service',
      'oxidal-preset-seed',
      'oxidal-native-worker',
      'oxidal-audio-worker',
      'oxidal-graph-worker',
      'oxidal-rig-worker',
    ]
  : ['oxidald'];
mkdirSync(join(staging, 'bin'), { recursive: true });
for (const binary of binaries) {
  const destination = join(staging, 'bin', binary);
  copyFileSync(
    join(
      process.env.CARGO_TARGET_DIR ?? join(root, 'target'),
      'release',
      binary,
    ),
    destination,
  );
  if (
    /\/(?:Users|home)\/[A-Za-z0-9_.-]+\//.test(
      readFileSync(destination).toString('latin1'),
    )
  )
    throw new Error(
      'Native artifact contains an unremapped private build path.',
    );
}
if (appliance) {
  run('node', [
    '--experimental-strip-types',
    'scripts/factory-bundles.mjs',
    '--output',
    join(staging, 'factory'),
  ]);
  copyFileSync(
    join(root, 'os/scripts/seed_factory.py'),
    join(staging, 'factory/seed.py'),
  );
  run('cargo', [
    'run',
    '--locked',
    '-p',
    'oxidal-release',
    '--',
    'stage-arm64',
    staging,
  ]);
  const holdBuild = join(root, '.local/hold-appliance');
  run('cmake', [
    '-S',
    'native/hold',
    '-B',
    holdBuild,
    '-DCMAKE_BUILD_TYPE=Release',
  ]);
  run('cmake', ['--build', holdBuild, '--parallel', '2']);
  run('ctest', ['--test-dir', holdBuild, '--output-on-failure']);
  cpSync(
    join(holdBuild, 'oxidal-hold.lv2'),
    join(staging, 'lv2/oxidal-hold.lv2'),
    { recursive: true },
  );
  const swellBuild = join(root, '.local/swell-appliance');
  run('cmake', [
    '-S',
    'native/swell',
    '-B',
    swellBuild,
    '-DCMAKE_BUILD_TYPE=Release',
  ]);
  run('cmake', ['--build', swellBuild, '--parallel', '2']);
  run('ctest', ['--test-dir', swellBuild, '--output-on-failure']);
  cpSync(
    join(swellBuild, 'oxidal-swell.lv2'),
    join(staging, 'lv2/oxidal-swell.lv2'),
    { recursive: true },
  );
  // Oxidal's own Rust effects: one shared object per crate, with its TTL
  // files and NOTICE, as an LV2 bundle. @see docs/native-effects.md
  const effects = [
    'bloom',
    'sustain',
    'echo',
    'motion',
    'moment',
    'fuzz',
    'wah',
    'filter',
  ];
  run(
    'cargo',
    [
      'build',
      '--locked',
      '--release',
      '--lib',
      ...effects.flatMap((effect) => ['-p', `oxidal-${effect}`]),
    ],
    { env: buildEnv },
  );
  for (const effect of effects) {
    const bundle = join(staging, `lv2/oxidal-${effect}.lv2`);
    mkdirSync(bundle, { recursive: true });
    copyFileSync(
      join(
        process.env.CARGO_TARGET_DIR ?? join(root, 'target'),
        'release',
        `liboxidal_${effect}.so`,
      ),
      join(bundle, `oxidal_${effect}.so`),
    );
    const crate = join(root, `crates/oxidal-${effect}`);
    for (const file of ['manifest.ttl', `${effect}.ttl`])
      copyFileSync(join(crate, 'lv2', file), join(bundle, file));
    copyFileSync(join(crate, 'NOTICE'), join(bundle, 'NOTICE'));
  }
  const pitchBuild = join(root, '.local/pitch-appliance');
  const nativeSource = join(root, '.local/tone3000/source');
  run('cmake', [
    '-S',
    'native/pitch',
    '-B',
    pitchBuild,
    '-DCMAKE_BUILD_TYPE=Release',
    `-DOXIDAL_PITCH_TONE3000_SOURCE=${nativeSource}`,
    `-DOXIDAL_PITCH_JUCE_SOURCE=${join(nativeSource, 'libs/juce')}`,
  ]);
  run('cmake', ['--build', pitchBuild, '--parallel', '2']);
  run('ctest', ['--test-dir', pitchBuild, '--output-on-failure']);
  cpSync(
    join(pitchBuild, 'oxidal-pitch.lv2'),
    join(staging, 'lv2/oxidal-pitch.lv2'),
    { recursive: true },
  );
  mkdirSync(join(staging, 'licenses'), { recursive: true });
  copyFileSync(
    join(root, 'native/tone3000/NOTICE-split.md'),
    join(staging, 'licenses/PiPedal-split.md'),
  );
  // The adapter library compiles TONE3000 and nam-a2-engine source (both MIT).
  for (const [from, to] of [
    ['native/tone3000/LICENSE-TONE3000', 'licenses/TONE3000-LICENSE'],
    ['native/tone3000/LICENSE-NAM-A2-ENGINE', 'licenses/nam-a2-engine-LICENSE'],
  ])
    copyFileSync(join(root, from), join(staging, to));
  mkdirSync(join(staging, 'lib'), { recursive: true });
  copyFileSync(
    join(buildEnv.OXIDAL_TONE3000_LIB_DIR, 'liboxidal_tone3000.so'),
    join(staging, 'lib/liboxidal_tone3000.so'),
  );
  cpSync(
    join(root, 'native/tone3000/sources.json'),
    join(staging, 'native-sources.json'),
  );
  cpSync(
    join(buildEnv.OXIDAL_TONE3000_LIB_DIR, 'qualification-build.json'),
    join(staging, 'native-build.json'),
  );
}
cpSync(
  join(root, 'licenses/artwork-https'),
  join(staging, 'licenses/artwork-https'),
  { recursive: true },
);
cpSync(join(root, 'licenses/terminal'), join(staging, 'licenses/terminal'), {
  recursive: true,
});
cpSync(join(root, 'licenses/symphonia'), join(staging, 'licenses/symphonia'), {
  recursive: true,
});
cpSync(join(root, 'apps/web/dist'), join(staging, 'ui'), { recursive: true });
cpSync(join(root, 'os/config'), join(staging, 'os/config'), {
  recursive: true,
});
cpSync(join(root, 'os/manifests'), join(staging, 'os/manifests'), {
  recursive: true,
});
cpSync(join(root, 'os/scripts/provision.py'), join(staging, 'os/provision.py'));
mkdirSync(join(staging, 'os/scripts'), { recursive: true });
cpSync(
  join(root, 'os/scripts/development_deploy.py'),
  join(staging, 'os/scripts/development_deploy.py'),
);
const files = {};
function inventory(folder, prefix = '') {
  for (const entry of readdirSync(folder)) {
    const file = join(folder, entry);
    const key = prefix + entry;
    if (statSync(file).isDirectory()) inventory(file, `${key}/`);
    else
      files[key] = createHash('sha256')
        .update(readFileSync(file))
        .digest('hex');
  }
}
inventory(staging);
const manifest = {
  format: 2,
  files,
  versions,
  target,
  source_revision: git('rev-parse', 'HEAD'),
  working_tree: git('status', '--porcelain') ? 'dirty' : 'clean',
  hardware_qualified: false,
  content: appliance
    ? 'Linux appliance bundle with isolated native and LV2 playback; hardware unqualified'
    : 'native host preview plus web assets; not a flashable Pi image',
  engine_available: appliance,
};
writeFileSync(
  join(staging, 'manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
const archive = `${name}.tar.gz`;
run('tar', ['-czf', join(output, archive), '-C', output, name]);
const checksum = createHash('sha256')
  .update(readFileSync(join(output, archive)))
  .digest('hex');
writeFileSync(join(output, 'SHA256SUMS'), `${checksum}  ${archive}\n`);
console.log(
  `Packaged ${archive}; sha256 ${checksum}. No publication performed.`,
);
