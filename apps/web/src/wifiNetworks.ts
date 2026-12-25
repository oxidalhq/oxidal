// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { WifiNetwork } from '@oxidal/design-system/patterns/network-settings';

import type { NetworkState } from './api';

/** Networks in range, with what this device can do about each one. Setup and
 * Settings show the same rows.
 * @see docs/device-service.md
 */
export function wifiNetworks(state: NetworkState | null): WifiNetwork[] {
  const capabilities = state?.capabilities;
  return (state?.networks ?? []).map((network) => {
    const secured = Boolean(network.security && network.security !== '--');
    const saved =
      state?.saved.filter(
        (profile) =>
          profile.managed && !profile.active && profile.ssid === network.ssid,
      ) ?? [];
    const savedId = saved.length === 1 ? saved[0]!.uuid : undefined;
    const supportedSecurity =
      !secured ||
      (/WPA2/.test(network.security) && !/802\.1X|EAP/.test(network.security));
    const ambiguous =
      !secured &&
      state?.networks.some(
        (other) =>
          other.ssid === network.ssid &&
          other.security &&
          other.security !== '--',
      );
    const joinDisabled =
      saved.length > 1
        ? true
        : savedId
          ? !capabilities?.saved_connect
          : !supportedSecurity ||
            (!secured && (!capabilities?.open_join || ambiguous));
    return {
      ssid: network.ssid,
      strength: network.signal >= 66 ? 3 : network.signal >= 33 ? 2 : 1,
      secured,
      savedId,
      connected: network.active,
      joinDisabled: Boolean(joinDisabled),
      reason: !supportedSecurity
        ? 'Requires WPA2 Personal'
        : ambiguous
          ? 'Also advertised as secured · choose a different network'
          : saved.length > 1
            ? 'Choose a saved profile below'
            : joinDisabled
              ? 'Update device service to join this network'
              : undefined,
    };
  });
}
