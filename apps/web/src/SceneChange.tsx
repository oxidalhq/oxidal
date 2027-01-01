// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Waveform } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

import {
  Button,
  type ButtonProps,
} from '@oxidal/design-system/components/button';
import {
  Segment,
  SegmentedControl,
} from '@oxidal/design-system/components/segmented';
import { Slider } from '@oxidal/design-system/components/slider';
import { Caption } from '@oxidal/design-system/components/text';

import { AdjustmentDialog } from './AdjustmentDialog';
import { type SceneBlends, sceneBlends } from './api';
import { friendlyError } from './lib/friendlyError';

const MAX_SECONDS = 10;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/**
 * How this preset changes scene. Trails: the outgoing scene stops getting
 * guitar, so its delay and reverb ring out. Blend: the whole outgoing scene
 * keeps sounding and fades out over a few seconds. Stored on the unit.
 * @see docs/audio.md
 */
export function SceneChange({
  preset,
  disabled,
  trails = false,
  variant = 'ghost',
}: {
  /** The preset's stable id. */
  preset: string;
  disabled?: boolean;
  /** Input-gated branches keep their effect histories audible. */
  trails?: boolean;
  variant?: ButtonProps['variant'];
}) {
  const [blends, setBlends] = useState<SceneBlends | null | 'unsupported'>(
    null,
  );
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // The slider's position while dragging; saved when it is let go.
  const [draft, setDraft] = useState<number | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    sceneBlends(undefined, abort.signal)
      .then((b) => setBlends(b ?? 'unsupported'))
      .catch(() => {});
    return () => abort.abort();
  }, []);
  if (blends === 'unsupported' || blends == null) return null;
  const saved = blends.blends[preset] ?? 0;
  const blend = draft ?? saved;
  const commit = () => {
    if (draft != null && draft !== saved) void set(draft);
    setDraft(null);
  };
  async function set(blend_ms: number) {
    setBusy(true);
    setError('');
    try {
      const next = await sceneBlends({ preset, blend_ms });
      if (next) setBlends(next);
    } catch (cause) {
      setError(friendlyError(cause, 'change the scene'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size="sm"
        aria-label={`Scene change: ${blend ? `blend ${seconds(blend)}` : trails ? 'trails' : 'cut'}`}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Waveform aria-hidden="true" /> Scene change ·{' '}
        {blend ? `blend ${seconds(blend)}` : trails ? 'tails ring out' : 'cut'}
      </Button>
      {open && (
        <AdjustmentDialog title="Scene change" onCancel={() => setOpen(false)}>
          <div className="grid min-w-0 items-start gap-3 [&>button]:max-w-full [&>button]:justify-self-start">
            <SegmentedControl
              value={blend ? 'blend' : 'trails'}
              disabled={busy}
              aria-label="Scene change"
              onValueChange={(value) => {
                if (value) {
                  setDraft(null);
                  void set(value === 'trails' ? 0 : saved || 2000);
                }
              }}
            >
              <Segment value="trails">{trails ? 'Trails' : 'Cut'}</Segment>
              <Segment value="blend">Blend</Segment>
            </SegmentedControl>
            <Caption>
              Blend fades the previous scene over 0.5–10 seconds. For switches
              between rigs, use Rig preferences → Rig spillover.
            </Caption>
            <Caption>
              {blend
                ? trails
                  ? 'The outgoing guitar feed fades while the new scene starts. Its echoes and reverb continue ringing.'
                  : 'The outgoing scene, including its echoes and reverb, fades out while the new one starts.'
                : trails
                  ? 'The outgoing scene stops getting your guitar. Its echoes and reverb ring out over the new scene.'
                  : 'This preset selects branch outputs, so outgoing echoes and reverb stop with the scene. Blend makes that change gradual.'}
            </Caption>
            {blend > 0 && (
              <div className="slider-field">
                <Slider
                  label="Blend time"
                  readout={seconds(blend)}
                  min={0.5}
                  max={MAX_SECONDS}
                  step={0.5}
                  disabled={busy}
                  value={[blend / 1000]}
                  onValueChange={([value]) => {
                    if (value != null) setDraft(Math.round(value * 1000));
                  }}
                  onValueCommit={([value]) => {
                    if (value != null) {
                      setDraft(null);
                      void set(Math.round(value * 1000));
                    }
                  }}
                  onBlur={commit}
                />
              </div>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </AdjustmentDialog>
      )}
    </>
  );
}
