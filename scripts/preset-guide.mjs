// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Writes the references that oxidal-mcp and its skill share: every capture and
// effect in Oxidal's own presets, the presets themselves, the installed LV2
// effects and the product documentation.
// Usage: node scripts/preset-guide.mjs <lv2.json> <captures.json>
//    or: node scripts/preset-guide.mjs --docs, for the product documentation alone
// Then format the skill with Prettier.
// Both inputs are lists read from a device: usable effects with their controls,
// and capture names by ID.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { allFactoryRecipes } from '../apps/web/src/factoryCatalog.ts';
import { factoryVoices } from '../apps/web/src/factoryVoices.ts';

const [, , lv2File, gearFile] = process.argv;
const crate = new URL('../crates/oxidal-mcp/', import.meta.url);
const references = new URL('skill/oxidal-presets/references/', crate);
mkdirSync(new URL('oxidal/', references), { recursive: true });
const NOTICE = [
  'SPDX-FileCopyrightText: 2026 Richard Sentino',
  'SPDX-License-Identifier: AGPL-3.0-only',
  'Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.',
];
const head = [
  ...NOTICE,
  'Written by scripts/preset-guide.mjs. Change the source, not this file.',
]
  .map((line) => `<!-- ${line} -->`)
  .join('\n');
const page = (name, text) =>
  writeFileSync(new URL(name, references), `${head}\n\n${text.trim()}\n`);
// Product documentation, with links that would lead nowhere made plain.
const docs = {
  bloom: 'native-bloom',
  compressor: 'native-compressor',
  echo: 'native-echo',
  eq: 'native-eq',
  filter: 'native-filter',
  fuzz: 'native-fuzz',
  gate: 'native-gate',
  hold: 'native-hold',
  hum: 'native-hum',
  moment: 'native-moment',
  motion: 'native-motion',
  overdrive: 'native-overdrive',
  pitch: 'native-pitch',
  sustain: 'native-sustain',
  swell: 'native-swell',
  wah: 'native-wah',
  scenes: 'mixed-engine',
  morph: 'morph',
  'preset-format': 'presets/format',
  'lv2-host': 'lv2',
  'lv2-packs': 'lv2-plugins',
  capacity: 'capacity',
  performance: 'performance',
  library: 'library',
  midi: 'midi',
  audio: 'audio',
  'nam-engine': 'native-tone3000',
  'factory-collection': 'factory-collection',
};
for (const [name, file] of Object.entries(docs)) {
  const text = readFileSync(
    new URL(`../docs/${file}.md`, import.meta.url),
    'utf8',
  )
    .replace(/<!--[\s\S]*?-->\s*/g, '')
    .replace(/(!?)\[([^\]]*)\]\((?!https?:)[^)]*\)/g, '$2');
  page(`oxidal/${name}.md`, text);
}
if (lv2File === '--docs') process.exit();

const effects = JSON.parse(readFileSync(lv2File, 'utf8'));
const names = JSON.parse(readFileSync(gearFile, 'utf8'));
const data = (name, value) => {
  writeFileSync(new URL(`data/${name}`, crate), JSON.stringify(value) + '\n');
  writeFileSync(
    new URL(`data/${name}.license`, crate),
    NOTICE.join('\n') + '\n',
  );
};
const cell = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .replaceAll('|', '/')
    .trim();
const row = (...cells) => `| ${cells.map(cell).join(' | ')} |`;
const table = (heads, rows) =>
  [row(...heads), row(...heads.map(() => '---')), ...rows].join('\n');
const round = (n) => Number(n.toPrecision(3));

// What each preset uses, and every value it gives each effect control.
const presets = allFactoryRecipes.map((recipe) => {
  const captures = new Set();
  const plugins = new Set();
  const keyed = {};
  const dig = (item) => {
    if (!item || typeof item !== 'object') return;
    if (typeof item.native === 'string') captures.add(item.native);
    if (typeof item.plugin === 'string') {
      plugins.add(item.plugin);
      if (item.key) keyed[item.key] = item.plugin;
    }
    for (const value of Object.values(item)) dig(value);
  };
  dig(recipe);
  return { recipe, captures, plugins, keyed };
});
const used = {};
const note = (plugin, controls) => {
  for (const [symbol, value] of Object.entries(controls ?? {}))
    if (typeof value === 'number')
      ((used[plugin] ??= {})[symbol] ??= []).push(value);
};
for (const { recipe, keyed } of presets) {
  const dig = (item) => {
    if (!item || typeof item !== 'object') return;
    if (typeof item.plugin === 'string') note(item.plugin, item.controls);
    for (const value of Object.values(item)) dig(value);
  };
  dig({ ...recipe, scenes: undefined });
  for (const scene of recipe.scenes)
    for (const [key, controls] of Object.entries(scene.controls ?? {}))
      if (keyed[key]) note(keyed[key], controls);
}
const middle = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (part) => round(sorted[Math.floor((sorted.length - 1) * part)]);
  return [at(0.1), at(0.5), at(0.9)];
};
const plain = (name) => name.replace(/^Oxidal · /, '');

// Captures
const voices = Object.entries(factoryVoices).map(([key, voice]) => {
  const id = voice.captures.map((c) => `${c.tone}:${c.model}`)[0];
  const [name, type] = names[id] ?? [];
  const within = presets
    .filter((p) => p.captures.has(key))
    .map((p) => plain(p.recipe.name));
  return { key, voice, id, name, type, within };
});
const groups = [
  ['clean', 'Clean amps'],
  ['crunch', 'Crunch amps'],
  ['high', 'High gain amps'],
  ['bass', 'Bass'],
  ['drive', 'Drive, fuzz and boost pedals'],
];
const rest = [...new Set(voices.map((v) => v.voice.gain))].filter(
  (g) => !groups.some(([k]) => k === g),
);
page(
  'captures.md',
  `# Captures in Oxidal's own presets

These ${voices.length} captures were chosen for Oxidal's ${presets.length} presets. **ID** is what \`build_preset\` takes as \`gear\`. A capture without a name here was not on the device this list was read from; \`find_gear\` says what is on yours. Presets name a few that use it, to open with \`read_preset\`.

${[...groups, ...rest.map((g) => [g, `${g?.[0]?.toUpperCase()}${g?.slice(1)}`])]
  .map(([gain, title]) => {
    const rows = voices.filter((v) => v.voice.gain === gain);
    return `## ${title}\n\n${table(
      ['Character', 'Capture', 'Type', 'ID', 'Used in', 'Presets'],
      rows.map((v) =>
        row(
          v.voice.character,
          v.name ?? 'Not on this device',
          v.type ?? '',
          v.id,
          v.within.length,
          v.within.slice(0, 4).join(', '),
        ),
      ),
    )}`;
  })
  .join('\n\n')}`,
);
data(
  'captures.json',
  Object.fromEntries(
    voices.map((v) => [
      v.id,
      {
        character: v.voice.character,
        gain: v.voice.gain,
        used_in: v.within.length,
        presets: v.within.slice(0, 5),
      },
    ]),
  ),
);

// Effects
// Recipes call effects by short names; their source lists the plug-in of each.
const source = readFileSync(
  new URL('../apps/web/src/factoryRecipes.ts', import.meta.url),
  'utf8',
);
const uris = Object.fromEntries(
  [
    ...source.matchAll(/^ {2}'?([\w() ._-]+?)'?:\s*'((?:https?|urn):[^']+)'/gm),
  ].map(([, name, uri]) => [name, uri]),
);
const byName = Object.fromEntries(
  Object.entries(uris).map(([name, uri]) => [
    name,
    effects.find((e) => e.uri === uri),
  ]),
);
const controls = (effect, values) =>
  table(
    [
      'Control',
      'Name',
      'Range',
      'Usual',
      'In Oxidal presets (low, middle, high)',
      'Choices',
    ],
    effect.controls.map((c) =>
      row(
        `\`${c.symbol}\``,
        c.name,
        `${round(c.from ?? 0)} to ${round(c.to ?? 0)}${c.unit ? ` ${c.unit}` : ''}`,
        round(c.usual),
        values?.[c.symbol] ? middle(values[c.symbol]).join(', ') : '',
        (c.choices ?? []).map(([v, l]) => `${round(v)} ${l}`).join(', '),
      ),
    ),
  );
const inPresets = Object.keys(used)
  .concat(presets.flatMap((p) => [...p.plugins]))
  .filter((name, at, all) => all.indexOf(name) === at)
  .map((name) => ({
    name,
    effect: byName[name],
    count: presets.filter((p) => p.plugins.has(name)),
  }))
  .sort((a, b) => b.count.length - a.count.length);
const missing = inPresets.filter((e) => !e.effect).map((e) => e.name);
if (missing.length) console.error('No control list for:', missing.join(', '));
page(
  'effects-used.md',
  `# Every effect in Oxidal's own presets

These ${inPresets.length} LV2 effects appear in Oxidal's ${presets.length} presets, most used first. The last numbers show what the presets really set: a low, a middle and a high value. Start from the middle one.

${inPresets
  .map(({ name, effect, count }) => {
    const where = count
      .slice(0, 6)
      .map((p) => plain(p.recipe.name))
      .join(', ');
    const about = cell(effect?.about).replace(/\(\*\).*$/, '');
    return `## ${name}\n\n${effect ? `\`${effect.uri}\` · ${effect.type ?? 'Effect'} · ${effect.audio}` : 'Not on the device this list was read from.'} · in ${count.length} presets, such as ${where}.\n\n${about ? `${about}\n\n` : ''}${effect?.controls.length ? controls(effect, used[name]) : ''}`.trim();
  })
  .join('\n\n')}`,
);
data(
  'effects.json',
  Object.fromEntries(
    inPresets
      .filter((e) => e.effect)
      .map(({ name, effect, count }) => [
        effect.uri,
        {
          used_in: count.length,
          presets: count.slice(0, 5).map((p) => plain(p.recipe.name)),
          typical: Object.fromEntries(
            Object.entries(used[name] ?? {}).map(([k, v]) => [k, middle(v)]),
          ),
        },
      ]),
  ),
);
const packs = {
  null: 'Oxidal and bundled',
  swh: 'SWH',
  guitarix: 'Guitarix',
  x42: 'x42',
  calf: 'Calf Studio Gear',
  mda: 'MDA',
  invada: 'Invada Studio',
  zam: 'ZamAudio',
  dpf: 'DISTRHO Ports',
  fomp: 'FOMP',
  dragonfly: 'Dragonfly Reverb',
};
page(
  'lv2-catalogue.md',
  `# LV2 effects that Oxidal can host

${effects.length} effects from Oxidal and its supported packs. Descriptions are the makers' own, and are left empty where they give none. An effect must be installed on the player's device: \`find_gear\` with kind \`effect\` shows what is, with ranges for every control. Some are instruments' tools, meters or test signals and do not suit a guitar rig.

${Object.entries(packs)
  .map(([id, title]) => {
    const rows = effects.filter((e) => String(e.pack ?? null) === id);
    return rows.length
      ? `## ${title}\n\n${table(
          ['Effect', 'Type', 'Audio', 'Controls', "Maker's description"],
          rows.map((e) =>
            row(
              e.name,
              e.type,
              e.audio,
              e.controls.map((c) => c.symbol).join(' '),
              cell(e.about).slice(0, 180),
            ),
          ),
        )}`
      : '';
  })
  .filter(Boolean)
  .join('\n\n')}`,
);

// Presets
page(
  'presets.md',
  `# Oxidal's own ${presets.length} presets

What each one is for, what it is built from and how its scenes are meant to be played. Search it for a genre, a piece of gear or a kind of sound, then open the preset with \`find_preset\` and \`read_preset\`.

${presets
  .map(({ recipe: r, captures, plugins }) => {
    const gear = [...captures].map((k) =>
      cell(factoryVoices[k]?.character ?? k),
    );
    return [
      `## ${plain(r.name)}`,
      '',
      `${cell(r.description)}`,
      '',
      `- **Genres:** ${(r.genres ?? r.categories ?? []).join(', ')}${r.era ? ` · ${r.era}` : ''}`,
      r.techniques?.length
        ? `- **Techniques:** ${r.techniques.join(', ')}`
        : '',
      `- **Scenes:** ${r.scenes.map((s) => s.name).join(', ')}`,
      gear.length ? `- **Captures:** ${gear.join('; ')}` : '',
      plugins.size ? `- **Effects:** ${[...plugins].join(', ')}` : '',
      r.inspiration ? `- **Inspiration:** ${cell(r.inspiration)}` : '',
      r.performance ? `- **How to play it:** ${cell(r.performance)}` : '',
    ]
      .filter((line, at) => line || at < 4)
      .join('\n');
  })
  .join('\n\n')}`,
);

console.log(
  `${voices.length} captures, ${inPresets.length} effects in ${presets.length} presets, ${effects.length} LV2 effects, ${Object.keys(docs).length} documents`,
);
