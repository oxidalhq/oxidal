// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, within } from 'storybook/test';

import { HealthStatus } from '@oxidal/design-system/widgets/health-status';

import type { MonitoringHistory } from '../../web/src/api';
import { RigHealth } from '../../web/src/RigHealth';

const meta = {
  title: 'Focus/Rig/Health',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;
const preset = { kind: 'rig', id: 'blue' } as const;
const sampleHistory: MonitoringHistory = {
  storage_limit_bytes: 500000000,
  interval_seconds: 5,
  dropped_samples: 0,
  skipped_records: 0,
  storage_error: false,
  records: Array.from({ length: 48 }, (_, i) => {
    const scene = Math.floor(i / 12);
    const name = ['Clean', 'Push', 'Beef', 'Lead'][scene]!;
    const peak = -9 + scene;
    const stereo = [
      { clips: 0, peak_dbfs: peak, rms_dbfs: -18 },
      { clips: 0, peak_dbfs: peak - 1, rms_dbfs: -19 },
    ] as const;
    return {
      schema: 1,
      recorder_session: 'demo',
      audio_session: 'worker',
      elapsed_ms: i * 5000,
      recorded_at_ms: 1797840000000 + i * 5000,
      readings: {
        preset,
        scene_name: name,
        scene_id: name,
        source: 'rig',
        audio_phase: 'stopped',
        graph_phase: 'stopped',
        rig_phase: 'running',
        sequence: i,
        audio_age_ms: 10,
        xruns: i >= 38 ? 3 : i >= 36 ? 1 : 0,
        host: {
          cpu_percent: 36 + scene * 4,
          memory_used_bytes: 50,
          memory_total_bytes: 100,
          temperature_c: 54,
        },
        audio: {
          frames: i * 240000,
          deadline_us: 1000,
          process_us_p50: 290,
          process_us_p95: 350 + scene * 130,
          process_us_max: 880,
          invalid_samples: 0,
          input: [...stereo],
          output: [...stereo],
        },
      },
    };
  }),
};
async function load() {
  return sampleHistory;
}
function Example() {
  const [show, open] = useState(true);
  return (
    <div className="flex min-h-screen items-start justify-end bg-background p-4">
      <HealthStatus
        readings={{ xruns: 3, dsp: { p95: 0.74, peak: 0.88 }, cpu: 48 }}
        onRigHealth={() => open(true)}
      />
      {show && (
        <RigHealth
          preset={preset}
          name="Beefy Blues Stack Dual"
          close={() => open(false)}
          load={load}
        />
      )}
    </div>
  );
}
export const Session: StoryObj = {
  render: () => <Example />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const sheet = within(
      await page.findByRole('dialog', { name: 'Rig health' }),
    );
    await expect(await sheet.findByText('Lead')).toBeVisible();
    await expect(sheet.getByText(/Across a switch/)).toBeVisible();
  },
};
