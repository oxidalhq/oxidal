// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * The model count for a tone: how many TONE3000 lists and, when fewer are on
 * this device, how many of them are here.
 */
export function modelCount(models?: number, onDevice?: number) {
  if (!models) return undefined;
  const all = models + (models === 1 ? ' model' : ' models');
  if (onDevice == null || onDevice >= models) return all;
  return `${onDevice} of ${all} on this device`;
}
