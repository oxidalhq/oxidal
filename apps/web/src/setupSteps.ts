// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { WifiSetupStage } from '@oxidal/design-system/patterns/wifi-setup';

import type {
  AudioDevices,
  NetworkState,
  SetupProgress,
  TestSoundResult,
} from './api';
import type { StreamConfig } from './generated/contract';

type StepId = NonNullable<SetupProgress['step']>;

/** Marks a step done or skipped, never both. */
export function leaveStep(
  progress: SetupProgress,
  step: StepId,
  kind: 'done' | 'skipped',
): SetupProgress {
  const without = (list: StepId[] = []) => list.filter((id) => id !== step);
  const next = {
    ...progress,
    done: without(progress.done),
    skipped: without(progress.skipped),
  };
  next[kind] = [...next[kind], step];
  return next;
}

/** Interfaces that can make sound, those with a guitar input first. */
export function setupInterfaces(devices: AudioDevices) {
  const inputs = new Set(
    devices.endpoints.filter((e) => e.direction === 'capture').map((e) => e.id),
  );
  return devices.endpoints
    .filter((e) => e.direction === 'playback')
    .map(({ id, name }) => ({
      id,
      name,
      caption: inputs.has(id) ? 'Input and output' : 'Output only',
    }))
    .sort((a, b) => Number(inputs.has(b.id)) - Number(inputs.has(a.id)));
}

/** Playing settings from the ones the test sound found. The guitar is taken
 * from the first input and feeds both sides. */
export function setupStream(found: TestSoundResult): StreamConfig | null {
  if (!found.input) return null;
  return {
    input: found.input,
    input_map: [0, 0],
    output: found.output,
    output_map: [0, found.output.channels > 1 ? 1 : 0],
  };
}

/** The Wi-Fi network this device is on, other than its own hotspot. */
export function joinedNetwork(state: NetworkState | null): string | undefined {
  return state?.networks.find((network) => network.active)?.ssid;
}

/** Where the Wi-Fi step is. The device decides once a change has started, so
 * a phone that comes back at another address sees the same stage. */
export function wifiStage(
  state: NetworkState | null,
  asked: string | null,
  failure: string,
  joinedSsid?: string,
  /** The country to ask about, until the player has answered. */
  country?: { likely: string | null },
): WifiSetupStage {
  if (state?.pending)
    return {
      step: 'move',
      ssid: joinedSsid ?? joinedNetwork(state) ?? 'the new network',
      secondsLeft: state.pending.seconds_remaining,
    };
  // On an ordinary Linux system the device service refuses to touch Wi-Fi, so
  // there is never a state to show.
  if (
    state
      ? !state.available || !state.interfaces.some((i) => i.kind === 'wifi')
      : failure
  )
    return { step: 'unavailable' };
  if (asked !== null) return { step: 'password', ssid: asked };
  const ssid = joinedNetwork(state);
  if (ssid) return { step: 'done', ssid };
  const error = failure ? { error: failure } : {};
  // An older device service cannot change it without restarting the hotspot.
  if (country && state?.capabilities?.country)
    return { step: 'country', country: country.likely, ...error };
  return { step: 'choose', ...error };
}
