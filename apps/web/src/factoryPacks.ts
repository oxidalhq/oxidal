// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Which effect pack supplies a plugin, by the plugin's name. Kept apart from
 * the metadata code so the catalogue can use it without a circular import.
 * @see docs/factory-collection.md
 */
const packByPrefix: [RegExp, string][] = [
  [/^Gx/, 'guitarix'],
  [/^Dragonfly/, 'dragonfly'],
  [/^Invada/, 'invada'],
  [/^x42/, 'x42'],
  [/^MDA/, 'mda'],
  [/^FOMP/, 'fomp'],
  [/^Calf/, 'calf'],
  [/^(Reverse Delay|Simple amplifier)/, 'swh'],
  [/^Za[mM]/, 'zam'],
  [
    /^(MVerb|MaGigaverb|MaFreeverb|3 Band EQ|Ping Pong Pan|Cycle Shifter|Soul Force)$/,
    'dpf',
  ],
];

/** The effect pack that supplies a plugin; Oxidal's own plugins need none. */
export function factoryPackFor(pluginName: string): string | undefined {
  return packByPrefix.find(([pattern]) => pattern.test(pluginName))?.[1];
}
