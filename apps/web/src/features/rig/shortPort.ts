// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** "SINCO · SINCO MIDI 1" is one controller: its name, short enough to clear the rig. */
export function shortPort(name: string) {
  const [device = name, port] = name.split(' · ');
  const short = port && !port.startsWith(device) ? name : device;
  return short.length > 16 ? short.slice(0, 15).trimEnd() + '…' : short;
}
