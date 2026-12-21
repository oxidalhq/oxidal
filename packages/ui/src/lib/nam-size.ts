// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

export function namSizeLabel(size: number, display?: string) {
  if (size === 0) return 'Lite';
  if (size === 1) return 'Full';
  return display || Number((100 * size).toFixed(1)) + '%';
}
