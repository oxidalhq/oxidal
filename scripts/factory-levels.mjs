#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Measure every factory sound on a development Pi and record the level trim
 * each scene needs to play at the Even out target on first play.
 *
 *   node scripts/factory-levels.mjs                # measure, print a summary
 *   node scripts/factory-levels.mjs --write        # record trims and readings
 *   node scripts/factory-levels.mjs --only MT-06,CL-05
 *   node scripts/factory-levels.mjs --bin /tmp/oxidal-levels/bin
 *   node scripts/factory-levels.mjs --missing --write   # only unrecorded sounds
 *
 * The recipes are built here exactly as Library builds them, with the
 * captures and effects the Pi has. A second daemon on the Pi saves and
 * measures them in a temporary folder (scripts/factory-levels-pi.py); the
 * installed library is only read. Sounds whose captures are not on the Pi are
 * listed and keep their recorded trim. Set OXIDAL_PI to choose the SSH target.
 *
 * @see docs/factory-collection.md
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { allFactoryRecipes } from '../apps/web/src/factoryCatalog.ts';
import {
  buildFactoryRecipe,
  factoryRoles,
} from '../apps/web/src/factoryRecipes.ts';
import {
  factoryVoices,
  isFactoryVoice,
} from '../apps/web/src/factoryVoices.ts';
import { root } from './process.mjs';

const { values } = parseArgs({
  options: {
    tone: { type: 'boolean' },
    'readings-only': { type: 'boolean' },
    write: { type: 'boolean' },
    only: { type: 'string' },
    bin: { type: 'string', default: '/opt/oxidal/bin' },
    workers: { type: 'string', default: '3' },
    peak: { type: 'string' },
    out: { type: 'string', default: 'results' },
    from: { type: 'string' },
    missing: { type: 'boolean' },
  },
});
if (values.tone && values.write)
  throw new Error('Tone comparisons are read-only.');
const host = process.env.OXIDAL_PI ?? 'oxidal-admin@oxidal.local';
/** Keep these three equal to crates/oxidal-api/src/calibration.rs. */
const TARGET_LUFS = -25;
const PEAK_DB = -18;
const SECONDS = 8;
const levelsPath = join(root, 'apps/web/src/recipes/factoryLevels.json');
const work = join(root, '.local/factory-levels');
mkdirSync(work, { recursive: true });

function ssh(command, input) {
  const result = spawnSync('ssh', ['-o', 'BatchMode=yes', host, command], {
    input,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  if (result.status !== 0)
    throw new Error(`${command}: ${result.stderr.slice(-400)}`);
  return result.stdout;
}
const api = (path) =>
  JSON.parse(ssh(`curl -sf 'http://127.0.0.1:3210/api/v1/${path}'`));

const recorded = JSON.parse(readFileSync(levelsPath, 'utf8'));
function hasReadings(recipe) {
  const readings = recorded.levels[recipe.id]?.loudness ?? {};
  if (!recipe.scenes.length) return Object.hasOwn(readings, '*');
  return recipe.scenes.every((scene) => Object.hasOwn(readings, scene.name));
}

function measure() {
  const captures = Object.fromEntries(
    api('tone3000/voice').captures.map((c) => [
      `${c.tone_id}:${c.model_id}`,
      c.source,
    ]),
  );
  const plugins = api('plugins/lv2?sample_rate=48000').plugins;
  const stream = api('audio').configured.stream;
  const references = api('presets').presets.map((p) => p.sha256);

  function sourceFor(role) {
    if (!isFactoryVoice(role)) return undefined;
    for (const c of factoryVoices[role].captures) {
      const key = Object.keys(captures).find((k) =>
        c.model === undefined
          ? k.startsWith(`${c.tone}:`)
          : k === `${c.tone}:${c.model}`,
      );
      if (key) return captures[key];
    }
    return undefined;
  }

  const only = values.only ? new Set(values.only.split(',')) : null;
  const plan = {
    tone: values.tone,
    captures: {},
    references: only || values.missing ? [] : references,
    builds: [],
    stream,
    // --peak plays the phrase at another level, to see how hard a scene is driven.
    peak_db: values.peak ? Number(values.peak) : PEAK_DB,
    seconds: SECONDS,
  };
  const skipped = [];
  /** Where each capture is read from in the installed library, by sha256. */
  const wanted = {};
  for (const recipe of allFactoryRecipes) {
    if (only && !only.has(recipe.id)) continue;
    if (values.missing && hasReadings(recipe)) continue;
    const bindings = {};
    const missing = [];
    for (const role of factoryRoles(recipe)) {
      const source = sourceFor(role);
      if (!source) {
        missing.push(role);
        continue;
      }
      // The measuring library receives each capture as an original preset.
      const sha = source.preset.sha256;
      wanted[sha] = source.source;
      bindings[role] = {
        preset: source.preset,
        source: { kind: 'original', preset: sha },
      };
    }
    if (missing.length) {
      skipped.push({
        id: recipe.id,
        why: `no capture for ${missing.join(', ')}`,
      });
      continue;
    }
    let request;
    try {
      request = buildFactoryRecipe(
        recipe,
        plugins,
        bindings,
        'local',
        crypto.randomUUID(),
        { nam_size: 1, multi_core: true, parameters: {} },
      );
    } catch (error) {
      skipped.push({ id: recipe.id, why: String(error.message ?? error) });
      continue;
    }
    for (const source of Object.values(bindings))
      plan.captures[source.preset.sha256] = wanted[source.preset.sha256];
    const manifest = JSON.parse(request.manifest_json);
    const sceneList = (
      manifest.extensions['urn:oxidal:scenes:5'] ??
      manifest.extensions['urn:oxidal:scenes:4'] ??
      manifest.extensions['urn:oxidal:scenes:3'] ??
      manifest.extensions['urn:oxidal:scenes:2'] ??
      manifest.extensions['urn:oxidal:scenes:1']
    )?.scenes;
    const scenes = sceneList?.map((s) => ({ id: s.id, name: s.name })) ?? [
      { id: null, name: '*' },
    ];
    plan.builds.push({
      id: recipe.id,
      request,
      scenes,
      captures: Object.values(bindings).map((b) => b.preset.sha256),
    });
  }
  console.log(
    `Built ${plan.builds.length} of ${allFactoryRecipes.length} sounds; ${skipped.length} skipped`,
  );
  writeFileSync(join(work, 'skipped.json'), JSON.stringify(skipped, null, 1));

  const remote = '/tmp/oxidal-factory-levels';
  ssh(`mkdir -p ${remote} && cat > ${remote}/plan.json`, JSON.stringify(plan));
  ssh(
    `cat > ${remote}/run.py`,
    readFileSync(join(root, 'scripts/factory-levels-pi.py'), 'utf8'),
  );
  ssh(
    `sudo -n cat /var/lib/oxidal/presets/native-defaults.json > ${remote}/native-defaults.json 2>/dev/null || echo '{}' > ${remote}/native-defaults.json`,
  );
  console.log('Measuring on the Pi…');
  ssh(
    `python3 ${remote}/run.py --plan ${remote}/plan.json --bin ${values.bin} --workers ${values.workers} --native-defaults ${remote}/native-defaults.json --output ${remote}/results.jsonl`,
  );
  const measuredRows = ssh(`cat ${remote}/results.jsonl`)
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  writeFileSync(
    join(work, `${values.out}.json`),
    JSON.stringify(measuredRows, null, 1),
  );
  return measuredRows;
}
/** --from reads an earlier pass again instead of measuring. */
const rows = values.from
  ? JSON.parse(readFileSync(join(work, `${values.from}.json`), 'utf8'))
  : measure();

/** A scene's trim comes from its stereo reading. The recorded [stereo, mono]
 * readings then make either mode exact once the sound is saved. */
const readings = new Map();
const failed = [];
for (const row of rows) {
  if (row.kind === 'tone3000') continue;
  if (row.lufs === undefined) failed.push(row);
  else readings.set(`${row.id}\n${row.scene}`, row.lufs);
}
const next = structuredClone(recorded.levels);
const recipes = new Map(allFactoryRecipes.map((recipe) => [recipe.id, recipe]));
/** What a trim adds to a scene in dB: scene gains stop at 4 (+12 dB). */
const applied = (level, trim) =>
  20 * Math.log10(Math.min(4, level * 10 ** (trim / 20)) / level);
let worst = 0;
for (const [key, pair] of readings) {
  const [id, scene] = key.split('\n');
  const error = TARGET_LUFS - pair[0];
  worst = Math.max(worst, Math.abs(error));
  const entry = (next[id] ??= {});
  // A whole-rig reading cannot stand in for a newly added scene.
  if (scene !== '*' && entry.loudness) delete entry.loudness['*'];
  const level =
    recipes.get(id)?.scenes.find((s) => s.name === scene)?.level ?? 1;
  // Only a scene has a level to trim; another sound relies on its reading.
  if (values['readings-only'] || scene === '*' || !(level > 0)) {
    entry.loudness = { ...entry.loudness, [scene]: pair };
    continue;
  }
  const before = entry.trim?.[scene] ?? 0;
  // A scene level carries at most 24 dB either way; Even out covers the rest.
  const trim =
    Math.max(-24, Math.min(24, Math.round((before + error) * 2) / 2)) + 0;
  entry.trim = { ...entry.trim, [scene]: trim };
  // The trim is a plain gain at the end of the scene, so the reading moves
  // by exactly what the trim adds.
  const moved = applied(level, trim) - applied(level, before);
  entry.loudness = {
    ...entry.loudness,
    [scene]: pair.map((lufs) => Math.round((lufs + moved) * 100) / 100),
  };
}
const tone = rows.filter((r) => r.kind === 'tone3000');
console.log(
  `Measured ${readings.size} scenes; ${failed.length} failed; furthest from target ${worst.toFixed(1)} dB`,
);
if (tone.length)
  console.log(
    'TONE3000 presets:',
    tone
      .map(
        (r) =>
          `${r.id.slice(0, 6)} ${r.mono ? 'mono' : 'stereo'} ${r.lufs ?? r.error}`,
      )
      .join(', '),
  );
if (values.write) {
  const sorted = Object.fromEntries(
    Object.keys(next)
      .sort()
      .map((id) => [id, next[id]]),
  );
  writeFileSync(
    levelsPath,
    JSON.stringify({ ...recorded, levels: sorted }, null, 2) + '\n',
  );
  console.log(`Wrote ${levelsPath}`);
}
