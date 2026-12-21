// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';
export type Pin = {
  block: string;
  port: string;
  source: string;
  label: string;
};
export function useFavorites() {
  const [pins, setPins] = useState<Pin[]>([]);
  const [visible, show] = useState(false);
  return { pins, setPins, visible, show };
}
export type FavoritesState = ReturnType<typeof useFavorites>;
