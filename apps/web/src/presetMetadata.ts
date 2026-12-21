// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { LibraryCatalog, PresetDetails } from './api';
type Entry = Pick<LibraryCatalog['items'][number], 'kind' | 'id' | 'name'>;
export const detailsKey = (entry: Pick<Entry, 'kind' | 'id'>) =>
  `${entry.kind}:${entry.id}`;
export function presetSearchText(
  name: string,
  details: PresetDetails | undefined,
) {
  return [
    name,
    details?.description ?? '',
    ...(details?.categories ?? []),
  ].join(' ');
}
export function detailsMatch(
  name: string,
  details: PresetDetails | undefined,
  query: string,
  category = '',
) {
  return (
    (!category ||
      !!details?.categories.some(
        (c) => c.toLocaleLowerCase() === category.toLocaleLowerCase(),
      )) &&
    presetSearchText(name, details)
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase())
  );
}
