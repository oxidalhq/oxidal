// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { EvenOutPresetPanel } from '@oxidal/design-system/patterns/rig-levels';

import { calibration, type CalibrationState } from '../../api';
import { friendlyError } from '../../lib/friendlyError';
import { useResource } from '../../resourceContext';

/** @see docs/audio.md */
export function EvenOutPreset() {
  const resource = useResource();
  const preset = resource?.preset;
  const [job, setJob] = useState<CalibrationState['progress']>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const running = !!job?.running;
  useEffect(() => {
    if (!running) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void calibration(undefined, abort.signal)
        .then((result) => {
          if (!abort.signal.aborted) setJob(result?.progress);
        })
        .catch((cause) => {
          if (!abort.signal.aborted) {
            setError(friendlyError(cause, 'check Even out'));
            setJob(undefined);
          }
        });
    }, 1000);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [job, running]);
  if (!resource || preset?.kind === 'graph') return null;
  async function measure() {
    if (!preset || pending || running) return;
    setError('');
    setPending(true);
    try {
      const result = await calibration({ run_preset: preset });
      if (!result)
        throw new Error('Update the audio service to measure one preset.');
      setJob(result.progress);
    } catch (cause) {
      setError(friendlyError(cause, 'even out this preset'));
    } finally {
      setPending(false);
    }
  }
  return (
    <EvenOutPresetPanel
      preset={preset}
      pending={pending}
      running={running}
      measure={measure}
      job={job}
      error={error}
    />
  );
}
