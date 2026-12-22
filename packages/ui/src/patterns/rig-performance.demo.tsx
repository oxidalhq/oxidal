// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { type ProcessingChoice, RigPerformance } from './rig-performance';
import { processingFigures } from './rig-processing';

/** Sample worker readings for both the full Focus rig and telemetry stories. */
export function usePerformancePreview(frames: number, audio?: () => void) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<ProcessingChoice>({ enabled: false });
  const stream = { period_frames: frames, periods: 4, sample_rate: 48000 };
  const rows = ['Drive', 'Rhythm', 'Lead'].map((name, i) => {
    const exception = choice.enabled ? choice.instances?.[name] : undefined;
    const rate = choice.enabled
      ? (exception?.oversampling ?? choice.oversampling ?? 2)
      : 2;
    const saved = i === 2 ? 1 : 0;
    const size = choice.enabled
      ? (exception?.blocks?.amp ?? choice.nam_size ?? saved)
      : saved;
    return {
      id: name,
      name,
      rate: rate + '×',
      blocks: [{ id: 'amp', name, size }],
      settings: [
        { target: 'block:amp:slimSize', value: size },
        { target: 'osEnabled', value: 1 },
        { target: 'osFactor', value: rate === 8 ? 1 : rate === 4 ? 0.5 : 0 },
      ],
    };
  });
  return {
    figures: processingFigures({ running: true, stream, instances: rows }, () =>
      setOpen(true),
    ),
    sheet: open && (
      <RigPerformance
        initial={choice}
        defaults={{
          nam_size: 1,
          multi_core: true,
          parameters: { osEnabled: 1, osFactor: 1 },
        }}
        stream={stream}
        instances={rows}
        close={() => setOpen(false)}
        audio={() => {
          setOpen(false);
          audio?.();
        }}
        apply={(next) => {
          setChoice(next);
          setOpen(false);
        }}
      />
    ),
  };
}
