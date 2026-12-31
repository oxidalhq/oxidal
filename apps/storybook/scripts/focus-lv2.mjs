// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Keep Storybook independent of the web build. Use the app's catalog snapshot
// and fill in display names and units from the shipped Oxidal port declarations.
import { readFile, writeFile } from 'node:fs/promises';
import { format } from 'prettier';
const root = new URL('../../../', import.meta.url);
const target = new URL('packages/ui/src/focus/lv2.fixture.json', root);
const read = (path) => readFile(new URL(path, root), 'utf8');
const plugins = JSON.parse(
  await read('apps/web/src/fixtures/factory-lv2.json'),
);
const units = {
  pc: '%',
  ms: 'ms',
  s: 's',
  hz: 'Hz',
  db: 'dB',
  bpm: 'BPM',
  degree: '°',
  semitone12TET: 'st',
};
const catalog = [];
for (const plugin of plugins) {
  const { uri, category, name, author } = plugin;
  const own = uri.match(/^urn:oxidal:plugin:([a-z]+)#/)?.[1];
  const ttl = own
    ? await read(
        ['hold', 'swell'].includes(own)
          ? 'native/' + own + '/' + own + '.ttl'
          : 'crates/oxidal-' + own + '/lv2/' + own + '.ttl',
      )
    : '';
  // Fuzz and Wah declare several ports on one line. Match the individual
  // port within the requested mono or stereo plugin.
  const definition =
    ttl
      .split('<' + uri + '>')
      .at(1)
      ?.split(/<urn:oxidal:plugin:/)[0] ?? '';
  const declarations = definition.split(/(?=lv2:symbol\s+")/);
  const ports = [];
  for (const p of plugin.ports) {
    const { symbol, minimum: min, maximum: max } = p;
    if (
      !p.control ||
      !p.input ||
      p.output ||
      p.latency ||
      p.not_on_gui ||
      min == null ||
      max == null ||
      min >= max
    )
      continue;
    const declaration = declarations.find(
      (d) => d.match(/^lv2:symbol\s+"([^"]+)"/)?.[1] === symbol,
    );
    if (own && !declaration)
      throw new Error('Missing port ' + uri + ' ' + symbol);
    const choices =
      p.scale_points?.length &&
      (p.enumeration || p.scale_points.length === max - min + 1)
        ? p.scale_points
        : undefined;
    ports.push({
      symbol,
      name: p.name ?? declaration?.match(/lv2:name "([^"]+)"/)?.[1],
      min,
      max,
      default: p.default ?? undefined,
      unit: p.unit ?? units[declaration?.match(/units:unit units:(\w+)/)?.[1]],
      group: p.group ?? undefined,
      priority: p.display_priority ?? undefined,
      integer: p.integer || undefined,
      logarithmic: p.logarithmic || undefined,
      kind: p.toggled ? 'toggle' : choices ? 'choice' : 'range',
      choices,
    });
  }
  catalog.push({
    uri,
    name,
    category: category ?? undefined,
    author: author ?? undefined,
    ports,
  });
}
const data = await format(JSON.stringify(catalog), { parser: 'json' });
if (process.argv.includes('--write')) await writeFile(target, data);
else if ((await readFile(target, 'utf8')) !== data)
  throw new Error(
    'Refresh the Focus LV2 catalog with node scripts/focus-lv2.mjs --write',
  );
console.log(
  catalog.length +
    ' plugins, ' +
    catalog.reduce((n, p) => n + p.ports.length, 0) +
    ' input controls',
);
