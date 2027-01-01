// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';

import { root, run, rustEnv } from './process.mjs';

const cargo = (...args) =>
  run('rustup', ['run', '1.95.0', 'cargo', ...args], { env: rustEnv() });
const workspace = ['--manifest-path', 'Cargo.toml'];
// Portable builds keep ALSA optional; native Linux checks and previews exercise the real backend.
const audioFeatures =
  process.platform === 'linux' ? ['--features', 'oxidal-api/alsa'] : [];
const nativeLibrary =
  process.env.OXIDAL_TONE3000_LIB_DIR ??
  join(
    root,
    '.local/tone3000',
    process.platform === 'linux' ? 'build-linux' : 'build',
  );
const targetDir = resolve(root, process.env.CARGO_TARGET_DIR ?? 'target');

// Playwright starts one temporary Oxidal device per invocation. Each layout
// should start with the same catalog and draft, even after another layout saved edits.
function runPlaybackBrowsers(grep, { env, only = [] }) {
  const args = [
    '--dir',
    'apps/web',
    'exec',
    'playwright',
    'test',
    '--grep',
    grep,
  ];
  const listing = execFileSync('pnpm', [...args, '--list', '--reporter=json'], {
    cwd: root,
    env,
    encoding: 'utf8',
  });
  const { projects } = JSON.parse(listing).config;
  if (!projects.length) throw new Error('No Playwright projects configured');
  // Compile first: Playwright gives its server only two minutes to start.
  run('node', ['scripts/tooling.mjs', 'e2e-build'], { env });
  const names = projects.map(({ name }) => name);
  const unknown = only.filter((name) => !names.includes(name));
  if (unknown.length)
    throw new Error(`Unknown Playwright projects: ${unknown.join(', ')}`);
  for (const name of only.length ? only : names) {
    run('pnpm', [...args, '--project', name], { env });
  }
}

// CI builds the adapter once and hands it to the other native jobs. Accept it
// only when it was made from these pinned sources and arrived unchanged.
function checkPreparedLibrary() {
  const digest = (file) =>
    createHash('sha256').update(readFileSync(file)).digest('hex');
  const record = JSON.parse(
    readFileSync(join(nativeLibrary, 'qualification-build.json'), 'utf8'),
  );
  const library = join(
    nativeLibrary,
    process.platform === 'linux'
      ? 'liboxidal_tone3000.so'
      : 'liboxidal_tone3000.dylib',
  );
  if (
    record.overlay_manifest_sha256 !==
      digest(join(root, 'native/tone3000/sources.json')) ||
    record.library_sha256 !== digest(library)
  )
    throw new Error('The prepared TONE3000 library is from other sources.');
}

const mode = process.argv[2];
if (mode === 'bootstrap') {
  cargo('fetch', '--locked', ...workspace);
  cargo(
    'install',
    '--locked',
    '--root',
    '.tools',
    'cargo-deny',
    '--version',
    '0.20.2',
  );
  cargo(
    'install',
    '--locked',
    '--root',
    '.tools',
    'cargo-machete',
    '--version',
    '0.9.2',
  );
  run('pnpm', ['exec', 'playwright', 'install', 'chromium', 'webkit'], {
    cwd: join(root, 'apps/web'),
  });
} else if (mode === 'lv2-check') {
  if (process.platform !== 'linux')
    throw new Error(
      'LV2 qualification requires Linux with liblilv-dev, lv2-dev and swh-lv2.',
    );
  const env = {
    ...rustEnv(),
    OXIDAL_LV2_EXTERNAL_DIR:
      process.env.OXIDAL_LV2_EXTERNAL_DIR ?? '/usr/lib/lv2',
  };
  run(
    'cargo',
    [
      'clippy',
      '--locked',
      '-p',
      'oxidal-lv2',
      '--features',
      'qualification',
      '--all-targets',
      '--',
      '-D',
      'warnings',
    ],
    { env },
  );
  run(
    'cargo',
    ['test', '--locked', '-p', 'oxidal-lv2', '--features', 'qualification'],
    { env },
  );
  const resourceKeys = [
    'OXIDAL_LV2_STATE_BUNDLE',
    'OXIDAL_LV2_STATE_URI',
    'OXIDAL_LV2_STATE_MODEL',
    'OXIDAL_LV2_STATE_KEY',
  ];
  if (resourceKeys.some((key) => process.env[key])) {
    if (!resourceKeys.every((key) => process.env[key]))
      throw new Error(
        'Resource-plugin qualification needs bundle, URI, model and state key.',
      );
    run(
      'cargo',
      [
        'test',
        '--locked',
        '-p',
        'oxidal-lv2',
        '--features',
        'qualification',
        '--test',
        'native',
        'external_resource_plugin_state_restores_after_asset_relocation',
        '--',
        '--ignored',
        '--nocapture',
      ],
      { env },
    );
  }
  run(
    'cargo',
    [
      'build',
      '--locked',
      '-p',
      'oxidal-lv2',
      '--features',
      'qualification',
      '--bin',
      'oxidal-graph-worker',
    ],
    { env },
  );
  run(
    'cargo',
    [
      'test',
      '--locked',
      '-p',
      'oxidal-api',
      '--features',
      'alsa',
      '--test',
      'graph_playback',
      '--',
      '--ignored',
      '--test-threads=1',
    ],
    {
      env: {
        ...env,
        OXIDAL_GRAPH_QUALIFY_NULL: '1',
        OXIDAL_TEST_GRAPH_WORKER: join(targetDir, 'debug/oxidal-graph-worker'),
        LV2_PATH: env.OXIDAL_LV2_EXTERNAL_DIR,
      },
    },
  );
  run('pnpm', ['test:e2e', '--grep', 'graph authoring'], {
    cwd: join(root, 'apps/web'),
    env: {
      ...env,
      OXIDAL_GRAPH_QUALIFY_NULL: '1',
      OXIDAL_EXPERIMENTAL_GRAPH: '1',
      LV2_PATH: env.OXIDAL_LV2_EXTERNAL_DIR,
    },
  });
} else if (mode === 'native-check') {
  // One part, or everything. CI runs the parts side by side:
  // library: build the TONE3000 adapter; rust: compiled checks;
  // editor and mixed: browser checks, optionally for named projects only.
  const [part = 'all', ...only] = process.argv.slice(3);
  if (!['all', 'library', 'rust', 'editor', 'mixed'].includes(part))
    throw new Error(`Unknown part of the native checks: ${part}`);
  const runs = (...parts) => part === 'all' || parts.includes(part);
  if (process.env.OXIDAL_TONE3000_PREPARED === '1') checkPreparedLibrary();
  else run('python3', ['native/tone3000/build.py']);
  if (part === 'library') process.exit(0);
  const env = {
    ...rustEnv(),
    OXIDAL_TONE3000_LIB_DIR: nativeLibrary,
    OXIDAL_TONE3000_FACTORY_DIR: join(
      root,
      '.local/tone3000/source/resources/factory-presets',
    ),
    OXIDAL_TONE3000_TEST_MODEL: join(
      root,
      '.local/tone3000/source/test/files/a2-amp-test.nam',
    ),
    OXIDAL_QUALIFICATION_DATA: mkdtempSync(join(tmpdir(), 'oxidal-native-')),
  };
  if (runs('rust'))
    run(
      'cargo',
      [
        'clippy',
        '--locked',
        '--workspace',
        '--features',
        process.platform === 'linux'
          ? 'oxidal-tone3000/audio-qualification,oxidal-api/alsa,oxidal-engine/qualification'
          : 'oxidal-tone3000/native',
        '--all-targets',
        '--',
        '-D',
        'warnings',
      ],
      { env },
    );
  // This also makes the models and preset that the other parts load.
  run(
    'cargo',
    [
      'run',
      '--locked',
      '--release',
      '-p',
      'oxidal-tone3000',
      '--features',
      'native',
      '--example',
      'qualify',
    ],
    { env },
  );
  if (runs('rust')) {
    // A staged model becomes a one-model owned preset in the isolated worker.
    run(
      'cargo',
      [
        'build',
        '--locked',
        '-p',
        'oxidal-tone3000',
        '--features',
        'native',
        '--bin',
        'oxidal-native-worker',
      ],
      { env },
    );
    run('cargo', ['test', '--locked', '-p', 'oxidal-api', '--lib', 'voice'], {
      env: {
        ...env,
        OXIDAL_TEST_NATIVE_WORKER: join(
          targetDir,
          'debug/oxidal-native-worker',
        ),
      },
    });
  }
  if (process.platform === 'linux') {
    const holdBuild = join(root, '.local/hold-qualification');
    const holdInstall = join(root, '.local/hold-qualification-install');
    run('cmake', [
      '-S',
      'native/hold',
      '-B',
      holdBuild,
      '-DCMAKE_BUILD_TYPE=Release',
    ]);
    run('cmake', ['--build', holdBuild, '--parallel', '2']);
    run('ctest', ['--test-dir', holdBuild, '--output-on-failure']);
    run('cmake', ['--install', holdBuild, '--prefix', holdInstall]);
    env.OXIDAL_LV2_EXTERNAL_DIR ??= '/usr/lib/lv2';
    env.LV2_PATH = [
      join(holdInstall, 'lib/lv2'),
      process.env.LV2_PATH ?? env.OXIDAL_LV2_EXTERNAL_DIR,
    ].join(delimiter);
    // Every part runs qualify_mixed below, which starts this worker.
    run(
      'cargo',
      [
        'build',
        '--locked',
        '-p',
        'oxidal-engine',
        '--features',
        'qualification',
        '--bin',
        'oxidal-rig-worker',
      ],
      { env },
    );
    env.OXIDAL_TEST_RIG_WORKER = join(targetDir, 'debug/oxidal-rig-worker');
    if (runs('rust')) {
      cargo(
        'build',
        '--locked',
        '--lib',
        '-p',
        'oxidal-echo',
        '-p',
        'oxidal-bloom',
        '-p',
        'oxidal-filter',
      );
      run(
        'cargo',
        [
          'test',
          '--locked',
          '-p',
          'oxidal-engine',
          '--features',
          'qualification',
        ],
        { env },
      );
      // The long-echo tests and the sound check need built effects as LV2
      // bundles.
      const bundles = join(env.OXIDAL_QUALIFICATION_DATA, 'own-effects');
      const bundle = (effect) => {
        const folder = join(bundles, `oxidal-${effect}.lv2`);
        mkdirSync(folder, { recursive: true });
        copyFileSync(
          join(targetDir, `debug/liboxidal_${effect}.so`),
          join(folder, `oxidal_${effect}.so`),
        );
        for (const file of ['manifest.ttl', `${effect}.ttl`])
          copyFileSync(
            join(root, `crates/oxidal-${effect}/lv2`, file),
            join(folder, file),
          );
        return folder;
      };
      const echoBundle = bundle('echo');
      bundle('filter');
      run(
        'cargo',
        [
          'test',
          '--locked',
          '-p',
          'oxidal-engine',
          '--features',
          'qualification',
          '--test',
          'tails',
          '--test',
          'sleeping_branches',
          'a_long_echo',
          '--',
          '--ignored',
        ],
        { env: { ...env, OXIDAL_ECHO_LV2_BUNDLE: echoBundle } },
      );
      // Plays a small preset through scene changes and listens for clicks,
      // holes, cut echoes and hiss. It also plants each fault to prove that
      // it would be found.
      run(
        'cargo',
        [
          'run',
          '--locked',
          '--release',
          '-p',
          'oxidal-engine',
          '--features',
          'native',
          '--example',
          'sound_check',
          '--',
          '--own',
          env.OXIDAL_QUALIFICATION_DATA,
          join(env.OXIDAL_QUALIFICATION_DATA, 'a2-preset.t3kpreset'),
        ],
        { env: { ...env, LV2_PATH: [bundles, env.LV2_PATH].join(delimiter) } },
      );
    }
    // Reuse the authored embedded fixture and isolated data root from the native
    // qualifier; no downloaded test scripts or extra provider credentials.
    // The browser checks load the presets it writes.
    run(
      'cargo',
      [
        'run',
        '--locked',
        '-p',
        'oxidal-engine',
        '--features',
        'qualification',
        '--example',
        'qualify_mixed',
      ],
      { env },
    );
    if (runs('rust')) {
      // A sleeping branch must wake as an always-running copy would, for A2 and
      // for a recurrent (LSTM) model, including a branch that starts asleep.
      run(
        'cargo',
        [
          'run',
          '--locked',
          '-p',
          'oxidal-engine',
          '--features',
          'qualification',
          '--example',
          'qualify_mixed',
          '--',
          '--sleep-branches',
        ],
        {
          env: {
            ...env,
            OXIDAL_TONE3000_TEST_LSTM: join(
              root,
              '.local/tone3000/source/plugin/NeuralAmpModelerCore/example_models/lstm.nam',
            ),
          },
        },
      );
      const audioEnv = {
        ...env,
        OXIDAL_TEST_GRAPH_WORKER: join(targetDir, 'debug/oxidal-graph-worker'),
        OXIDAL_TONE3000_TEST_LSTM: join(
          root,
          '.local/tone3000/source/plugin/NeuralAmpModelerCore/example_models/lstm.nam',
        ),
        OXIDAL_TONE3000_TEST_WAVENET: join(
          root,
          '.local/tone3000/source/plugin/NeuralAmpModelerCore/example_models/wavenet.nam',
        ),
        OXIDAL_TONE3000_TEST_FULL_RIG: join(
          root,
          '.local/tone3000/source/test/files/a2-amp-cab-test.nam',
        ),
        OXIDAL_AUDIO_QUALIFY_NULL: '1',
        OXIDAL_TEST_AUDIO_WORKER: join(targetDir, 'debug/oxidal-audio-worker'),
        OXIDAL_TEST_NATIVE_WORKER: join(
          targetDir,
          'debug/oxidal-native-worker',
        ),
        OXIDAL_NATIVE_TEST_MODELS: join(
          env.OXIDAL_QUALIFICATION_DATA,
          'audition-models',
        ),
        OXIDAL_NATIVE_TEST_PRESET: join(
          env.OXIDAL_QUALIFICATION_DATA,
          'a2-preset.t3kpreset',
        ),
      };
      run(
        'cargo',
        [
          'build',
          '--locked',
          '-p',
          'oxidal-tone3000',
          '--features',
          'audio-qualification',
          '--bins',
        ],
        { env: audioEnv },
      );
      run(
        'cargo',
        [
          'build',
          '--locked',
          '-p',
          'oxidal-lv2',
          '--features',
          'qualification',
          '--bin',
          'oxidal-graph-worker',
        ],
        { env },
      );
      run(
        'cargo',
        [
          'test',
          '--locked',
          '-p',
          'oxidal-api',
          '--features',
          'alsa',
          '--test',
          'rig_playback',
          '--',
          '--ignored',
        ],
        {
          env: {
            ...audioEnv,
            LV2_PATH: [
              join(env.OXIDAL_QUALIFICATION_DATA, 'test-plugins'),
              env.LV2_PATH,
            ].join(delimiter),
            OXIDAL_GRAPH_QUALIFY_NULL: '1',
            OXIDAL_RIG_QUALIFY_NULL: '1',
            OXIDAL_TEST_RIG_WORKER: env.OXIDAL_TEST_RIG_WORKER,
            OXIDAL_TEST_BUNDLE_ROOT: join(
              env.OXIDAL_QUALIFICATION_DATA,
              'worker-rigs',
            ),
            OXIDAL_TEST_RIG_REVISION_FILE: join(
              env.OXIDAL_QUALIFICATION_DATA,
              'mixed-preset-revision',
            ),
          },
        },
      );
      run(
        'cargo',
        [
          'test',
          '--locked',
          '-p',
          'oxidal-api',
          '--features',
          'alsa',
          '--test',
          'playback',
          '--',
          '--ignored',
        ],
        { env: audioEnv },
      );
    }
  }
  if (runs('editor'))
    runPlaybackBrowsers('native editor|playback lifecycle', {
      only,
      env: {
        ...env,
        OXIDAL_NATIVE_EDITOR: '1',
        ...(process.platform === 'linux'
          ? { OXIDAL_EXPERIMENTAL_AUDIO: '1', OXIDAL_AUDIO_QUALIFY_NULL: '1' }
          : {}),
        OXIDAL_NATIVE_TEST_MODELS: join(
          env.OXIDAL_QUALIFICATION_DATA,
          'audition-models',
        ),
        OXIDAL_NATIVE_TEST_PRESET: join(
          env.OXIDAL_QUALIFICATION_DATA,
          'a2-preset.t3kpreset',
        ),
      },
    });
  if (process.platform === 'linux' && runs('mixed')) {
    runPlaybackBrowsers('mixed rig authoring', {
      only,
      env: {
        ...env,
        OXIDAL_EXPERIMENTAL_RIG: '1',
        OXIDAL_EXPERIMENTAL_GRAPH: '1',
        OXIDAL_GRAPH_QUALIFY_NULL: '1',
        OXIDAL_RIG_QUALIFY_NULL: '1',
        OXIDAL_MIXED_TEST_ROOT: env.OXIDAL_QUALIFICATION_DATA,
        OXIDAL_NATIVE_TEST_MODELS: join(
          env.OXIDAL_QUALIFICATION_DATA,
          'audition-models',
        ),
      },
    });
  }
} else if (mode === 'check' || mode === 'core-check') {
  run('python3', ['scripts/check_repository.py']);
  cargo('fmt', ...workspace, '--all', '--check');
  cargo(
    'clippy',
    '--locked',
    ...workspace,
    '--workspace',
    ...audioFeatures,
    '--all-targets',
    '--',
    '-D',
    'warnings',
  );
  cargo('test', '--locked', ...workspace, '--workspace', ...audioFeatures);
  if (mode === 'check') {
    run('python3', [
      '-m',
      'unittest',
      'discover',
      '-s',
      'scripts',
      '-p',
      'test_*.py',
    ]);
    run('node', ['scripts/config-check.mjs']);
    cargo(
      'run',
      '--locked',
      '--quiet',
      '-p',
      'oxidal-release',
      '--',
      'check-workflows',
    );
    run('pnpm', ['presets:check']);
    run('pnpm', ['format:check']);
    run('pnpm', ['lint:tooling']);
    run('pnpm', ['contract:check']);
    run('pnpm', ['--dir', 'apps/web', 'check']);
    run('pnpm', ['--dir', 'apps/storybook', 'check']);
    run('sh', ['os/scripts/check.sh']);
    run('node', [
      '--test',
      'scripts/markdown.test.mjs',
      'scripts/commits.test.mjs',
      'scripts/import-order.test.mjs',
      'scripts/push-main.test.mjs',
    ]);
    run('node', ['scripts/dependencies.mjs']);
    if (process.env.OXIDAL_SKIP_E2E === '1')
      console.log('End-to-end coverage runs in the separate CI browser jobs.');
    else run('pnpm', ['test:e2e']);
    if (
      ['darwin', 'linux'].includes(process.platform) &&
      existsSync(join(root, '.local/tone3000/source'))
    ) {
      run('node', ['scripts/tooling.mjs', 'native-check']);
    } else {
      console.log(
        'Native TONE3000 qualification not run: use pnpm native:check on a supported macOS/Linux build host. Live audio remains pending.',
      );
    }
  }
} else if (['dev', 'preview', 'e2e-server', 'e2e-build'].includes(mode)) {
  cargo(
    'build',
    '--locked',
    ...workspace,
    '--bin',
    'oxidald',
    ...audioFeatures,
  );
  if (process.env.OXIDAL_NATIVE_EDITOR === '1') {
    run(
      'cargo',
      [
        'build',
        '--locked',
        '-p',
        'oxidal-tone3000',
        '--features',
        'native',
        '--bin',
        'oxidal-native-worker',
      ],
      {
        env: {
          ...rustEnv(),
          OXIDAL_TONE3000_LIB_DIR: nativeLibrary,
        },
      },
    );
  }
  if (process.env.OXIDAL_EXPERIMENTAL_AUDIO === '1') {
    if (process.platform !== 'linux')
      throw new Error('Experimental playback requires Linux ALSA.');
    const qualify = process.env.OXIDAL_AUDIO_QUALIFY_NULL === '1';
    if (qualify && !mode.startsWith('e2e-'))
      throw new Error('Null fixture is only enabled by the E2E server.');
    run(
      'cargo',
      [
        'build',
        '--locked',
        '-p',
        'oxidal-tone3000',
        '--features',
        qualify ? 'audio-qualification' : 'audio-worker',
        '--bin',
        'oxidal-audio-worker',
      ],
      {
        env: { ...rustEnv(), OXIDAL_TONE3000_LIB_DIR: nativeLibrary },
      },
    );
  }
  if (process.env.OXIDAL_EXPERIMENTAL_GRAPH === '1') {
    if (process.platform !== 'linux')
      throw new Error('Graph playback requires Linux ALSA.');
    const qualify = process.env.OXIDAL_GRAPH_QUALIFY_NULL === '1';
    if (qualify && !mode.startsWith('e2e-'))
      throw new Error('Null fixture is only enabled by the E2E server.');
    run(
      'cargo',
      [
        'build',
        '--locked',
        '-p',
        'oxidal-lv2',
        '--features',
        qualify ? 'qualification' : 'worker',
        '--bin',
        'oxidal-graph-worker',
      ],
      { env: rustEnv() },
    );
  }
  if (process.env.OXIDAL_EXPERIMENTAL_RIG === '1') {
    if (process.platform !== 'linux')
      throw new Error('Mixed playback requires Linux ALSA.');
    const qualify = process.env.OXIDAL_RIG_QUALIFY_NULL === '1';
    if (qualify && !mode.startsWith('e2e-'))
      throw new Error('Null fixture is only enabled by the E2E server.');
    run(
      'cargo',
      [
        'build',
        '--locked',
        '-p',
        'oxidal-engine',
        '--features',
        qualify ? 'qualification' : 'worker',
        '--bin',
        'oxidal-rig-worker',
      ],
      { env: { ...rustEnv(), OXIDAL_TONE3000_LIB_DIR: nativeLibrary } },
    );
  }
  if (mode === 'e2e-build') process.exit(0);
  const mappingPath =
    mode === 'e2e-server'
      ? join(mkdtempSync(join(tmpdir(), 'oxidal-e2e-')), 'mappings.json')
      : join(root, '.local/mappings.json');
  if (
    mode === 'e2e-server' &&
    (process.env.OXIDAL_AUDIO_QUALIFY_NULL === '1' ||
      process.env.OXIDAL_RIG_QUALIFY_NULL === '1') &&
    process.env.OXIDAL_NATIVE_TEST_MODELS
  ) {
    cpSync(
      process.env.OXIDAL_NATIVE_TEST_MODELS,
      join(dirname(mappingPath), 'presets/audition-models'),
      { recursive: true },
    );
  }
  const env = {
    ...process.env,
    OXIDAL_SIMULATOR: '1',
    ...(process.env.OXIDAL_EXPERIMENTAL_RIG === '1'
      ? { OXIDAL_RIG_WORKER: join(targetDir, 'debug/oxidal-rig-worker') }
      : {}),
    ...(process.env.OXIDAL_EXPERIMENTAL_GRAPH === '1'
      ? { OXIDAL_GRAPH_WORKER: join(targetDir, 'debug/oxidal-graph-worker') }
      : {}),
    ...(process.env.OXIDAL_EXPERIMENTAL_AUDIO === '1'
      ? { OXIDAL_AUDIO_WORKER: join(targetDir, 'debug/oxidal-audio-worker') }
      : {}),
    ...(process.env.OXIDAL_NATIVE_EDITOR === '1'
      ? {
          OXIDAL_NATIVE_WORKER: join(targetDir, 'debug/oxidal-native-worker'),
          OXIDAL_QUALIFICATION_DATA: mkdtempSync(
            join(tmpdir(), 'oxidal-editor-'),
          ),
        }
      : {}),
    OXIDAL_MAPPING_PATH: mappingPath,
    OXIDAL_PRESET_DIR: join(dirname(mappingPath), 'presets'),
    // Browser tests import backing tracks into their own temporary store.
    ...(mode === 'e2e-server'
      ? { OXIDAL_MEDIA_DIR: join(dirname(mappingPath), 'media') }
      : {}),
    OXIDAL_UI_DIR: join(root, 'apps/web/dist'),
  };
  const children = [
    spawn(join(targetDir, 'debug/oxidald'), [], {
      cwd: root,
      stdio: 'inherit',
      env,
    }),
  ];
  if (mode === 'dev')
    children.push(
      spawn('pnpm', ['--dir', 'apps/web', 'dev'], {
        cwd: root,
        stdio: 'inherit',
        detached: true,
      }),
    );
  let stopping = false;
  const stop = (code = 0) => {
    if (stopping) return;
    stopping = true;
    for (const child of children) {
      if (child.spawnargs[0] === 'pnpm' && child.pid) {
        try {
          process.kill(-child.pid, 'SIGTERM');
        } catch {
          /* Already stopped. */
        }
      } else child.kill('SIGTERM');
    }
    setTimeout(() => process.exit(code), 1000).unref();
  };
  process.on('SIGINT', () => stop());
  process.on('SIGTERM', () => stop());
  for (const child of children) {
    child.on('error', (error) => {
      console.error(error);
      stop(1);
    });
    child.on('exit', (code) => stop(code ?? 1));
  }
} else {
  throw new Error(`Unknown tooling operation: ${mode}`);
}
