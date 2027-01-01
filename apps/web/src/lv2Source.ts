// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { BlockSource } from '@oxidal/design-system/widgets/block-source';

import type { EffectPacks, Lv2Plugin } from './api';

// The exact URIs in Oxidal's own bundle manifests, and where each effect lives.
const own = new Map<string, { folder: string; licence: string }>(
  (
    [
      ['bloom', 'crates/oxidal-bloom'],
      ['echo', 'crates/oxidal-echo'],
      ['motion', 'crates/oxidal-motion'],
      ['sustain', 'crates/oxidal-sustain'],
      ['moment', 'crates/oxidal-moment'],
      ['wah', 'crates/oxidal-wah'],
      ['fuzz', 'crates/oxidal-fuzz'],
      ['filter', 'crates/oxidal-filter'],
      ['gate', 'crates/oxidal-gate'],
      ['compressor', 'crates/oxidal-compressor'],
      ['eq', 'crates/oxidal-eq'],
      ['overdrive', 'crates/oxidal-overdrive'],
      ['hum', 'crates/oxidal-hum'],
      ['hold', 'native/hold'],
      ['swell', 'native/swell'],
      ['pitch', 'native/pitch', 'MIT'],
    ] as const
  ).flatMap(([effect, folder, licence = 'AGPL-3.0']) =>
    ['mono', 'stereo'].map(
      (layout) =>
        [`urn:oxidal:plugin:${effect}#${layout}`, { folder, licence }] as const,
    ),
  ),
);

/** Whether Oxidal builds this effect. */
export const isOxidalEffect = (uri: string) => own.has(uri);

/** Source details use the bundle owner found by discovery, never a URI prefix. */
export function lv2Source(
  plugin: Lv2Plugin,
  packs: EffectPacks['packs'] = [],
): BlockSource | undefined {
  const effect = own.get(plugin.uri);
  if (effect) {
    const { folder, licence } = effect;
    return {
      kind: 'oxidal',
      title: plugin.name,
      crate: folder.replace('crates/', ''),
      licence,
      repo: `https://github.com/oxidalhq/oxidal/tree/main/${folder}`,
      // Pitch builds a pinned engine and has no algorithm references.
      ...(folder !== 'native/pitch' && {
        references: ['REFERENCES.md in the crate'],
        referencesUrl: `https://github.com/oxidalhq/oxidal/blob/main/${folder}/REFERENCES.md`,
      }),
    };
  }
  const pack = packs.find((p) => p.id === plugin.pack_id && p.installed);
  if (!pack) return;
  return {
    kind: 'lv2',
    title: plugin.name,
    author: plugin.author ?? undefined,
    category: plugin.category ?? undefined,
    uri: plugin.uri,
    homepage: plugin.homepage ?? undefined,
    pack: {
      name: pack.name,
      package: pack.package,
      version: pack.version ?? undefined,
      website: pack.website,
      qualification: pack.qualification,
      ...(pack.copyright_available
        ? {
            copyright: `/api/v1/packs/${encodeURIComponent(pack.id)}/copyright`,
          }
        : {}),
    },
  };
}
