// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

export const favouritesKey = 'oxidal-library-favourites';
export function readFavourites(): string[] {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(favouritesKey) ?? '[]',
    );
    return Array.isArray(saved)
      ? saved.filter((value): value is string => typeof value === 'string')
      : [];
  } catch {
    return [];
  }
}
