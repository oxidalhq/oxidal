// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
import type { StemModel } from '../patterns/add-ons';
import type { WifiNetwork } from '../patterns/network-settings';
import type { SetupInterface } from '../patterns/setup';

export const NETWORKS: WifiNetwork[] = [
  { ssid: 'Home 5G', strength: 3, secured: true },
  { ssid: 'Rehearsal Room', strength: 2, secured: true },
  { ssid: 'Venue Guest', strength: 1, secured: false },
];
export const MODELS: StemModel[] = [
  { mode: 'four', bytes: 168_683_501, installed: false, removable: false },
  { mode: 'six', bytes: 110_396_356, installed: false, removable: false },
];
export const PACKS = ['Guitarix', 'x42', 'MDA', 'Dragonfly Reverb', 'Invada'];
export const INTERFACES: SetupInterface[] = [
  { id: 'jogg', name: 'Hotone Jogg', caption: 'USB · 2 inputs, 2 outputs' },
  { id: 'hdmi', name: 'HDMI output', caption: 'No guitar input' },
];

export const STARTERS = [
  { id: 'START-01', name: 'Clean Start', caption: 'Warm, with a small room' },
  {
    id: 'START-02',
    name: 'Edge Start',
    caption: 'Light drive that follows you',
  },
  { id: 'START-03', name: 'Drive Start', caption: 'Thick rock rhythm' },
  { id: 'START-04', name: 'Heavy Start', caption: 'Tight and dark' },
];
