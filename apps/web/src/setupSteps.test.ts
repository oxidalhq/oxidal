// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { NetworkState } from './api';
import {
  leaveStep,
  setupInterfaces,
  setupStream,
  wifiStage,
} from './setupSteps';

const wifi: NetworkState = {
  available: true,
  message: '',
  interfaces: [
    { name: 'wlan0', kind: 'wifi', state: 'disconnected', connection: '' },
  ],
  networks: [],
  saved: [],
  wireless_enabled: true,
};
const probe = {
  endpoint: 'hw:CARD=Jogg,DEV=0',
  sample_rate: 48000,
  format: 's32' as const,
  period_frames: 128,
  periods: 3,
};

it('keeps a step either done or skipped', () => {
  const skipped = leaveStep({ done: ['wifi'] }, 'wifi', 'skipped');
  expect(skipped).toMatchObject({ done: [], skipped: ['wifi'] });
  expect(leaveStep(skipped, 'wifi', 'done')).toMatchObject({
    done: ['wifi'],
    skipped: [],
  });
});

it('lists interfaces with a guitar input first and leaves out inputs alone', () => {
  expect(
    setupInterfaces({
      backend_available: true,
      streaming_available: true,
      warnings: [],
      endpoints: [
        { id: 'hdmi', name: 'HDMI', direction: 'playback' },
        { id: 'jogg', name: 'Jogg', direction: 'playback' },
        { id: 'jogg', name: 'Jogg', direction: 'capture' },
        { id: 'mic', name: 'Microphone', direction: 'capture' },
      ],
    }).map(({ id }) => id),
  ).toEqual(['jogg', 'hdmi']);
});

it('feeds the guitar to both sides and needs an input', () => {
  const output = { ...probe, direction: 'playback' as const, channels: 1 };
  const input = { ...probe, direction: 'capture' as const, channels: 2 };
  expect(setupStream({ output })).toBeNull();
  expect(setupStream({ input, output })).toMatchObject({
    input_map: [0, 0],
    output_map: [0, 0],
  });
  expect(
    setupStream({ input, output: { ...output, channels: 2 } }),
  ).toMatchObject({ output_map: [0, 1] });
});

it('follows the device through a Wi-Fi change, wherever the browser returns', () => {
  expect(wifiStage(wifi, null, '')).toEqual({ step: 'choose' });
  expect(wifiStage(wifi, 'Home', '')).toEqual({
    step: 'password',
    ssid: 'Home',
  });
  const moved: NetworkState = {
    ...wifi,
    networks: [{ ssid: 'Home', signal: 80, security: 'WPA2', active: true }],
    pending: {
      phase: 'awaiting_confirmation',
      seconds_remaining: 70,
      transaction: 'one',
    },
  };
  expect(wifiStage(moved, 'Home', '')).toEqual({
    step: 'move',
    ssid: 'Home',
    secondsLeft: 70,
  });
  expect(wifiStage({ ...moved, pending: null }, null, '')).toEqual({
    step: 'done',
    ssid: 'Home',
  });
});

it('asks for the country first, when the device can change it', () => {
  const country = { likely: 'AU' };
  const able: NetworkState = {
    ...wifi,
    capabilities: { schema_version: 1, saved_connect: true, country: true },
  };
  expect(wifiStage(able, null, '', undefined, country)).toEqual({
    step: 'country',
    country: 'AU',
  });
  expect(wifiStage(able, null, '')).toEqual({ step: 'choose' });
  expect(wifiStage(wifi, null, '', undefined, country)).toEqual({
    step: 'choose',
  });
});

it('says so when Oxidal does not manage Wi-Fi', () => {
  expect(wifiStage({ ...wifi, available: false }, null, '')).toEqual({
    step: 'unavailable',
  });
  expect(wifiStage(null, null, 'refused')).toEqual({ step: 'unavailable' });
  expect(wifiStage({ ...wifi, interfaces: [] }, null, '')).toEqual({
    step: 'unavailable',
  });
});
