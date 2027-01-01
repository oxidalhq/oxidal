// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// A rig can be restored before the player has ever opened the catalogue.
// Only allow the compact mark after a visible, loaded primary logo.
export const contextKey = 'oxidal.tone3000.logo-seen';
export function toneLogoSeen() {
  try {
    return sessionStorage.getItem(contextKey) === 'yes';
  } catch {
    return false;
  }
}
