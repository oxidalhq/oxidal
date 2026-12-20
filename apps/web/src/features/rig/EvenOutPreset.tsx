import { useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';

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
    <section className="grid gap-2 text-sm" aria-label="Preset loudness">
      <Button
        variant="outline"
        disabled={!preset || pending || running}
        onClick={() => void measure()}
      >
        Even out this preset
      </Button>
      <p className="text-xs text-muted-foreground">
        {preset
          ? `Measures saved version ${preset.id.slice(0, 10)}${preset.kind === 'rig' ? ' and all its scenes' : ''}. Save first to include live edits. The output level can change when measurement finishes.`
          : 'Save and play the preset first.'}
      </p>
      {job && (
        <p role="status">
          {job.running
            ? `Measuring ${job.current ?? '…'} · ${job.done}/${job.total}`
            : job.error ||
              job.failed?.join(' · ') ||
              `Measured ${job.measured} of ${job.total}`}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
