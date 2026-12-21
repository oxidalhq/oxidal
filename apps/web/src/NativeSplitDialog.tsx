// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { Checkbox } from '@oxidal/design-system/components/checkbox';
import {
  ActionRow,
  FormField,
} from '@oxidal/design-system/components/form-layout';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@oxidal/design-system/components/select';
import { Loading, StateNotice } from '@oxidal/design-system/components/states';
import { Caption } from '@oxidal/design-system/components/text';

import { AdjustmentDialog } from './AdjustmentDialog';
import { type AssetArtwork, presetArtwork } from './api';
import { friendlyError } from './lib/friendlyError';
import { type NativeDraft, splitNative } from './rigDraft';

/** Select from immutable saved metadata, never the unsaved sounding session. */
export function NativeSplitDialog({
  effect,
  onSplit,
  onCancel,
}: {
  effect: NativeDraft;
  onSplit: (pair: [NativeDraft, NativeDraft]) => void;
  onCancel: () => void;
}) {
  const [blocks, setBlocks] = useState<AssetArtwork[]>([]);
  const [amp, setAmp] = useState('');
  const [cab, setCab] = useState('');
  const [input, setInput] = useState<'left' | 'right'>('left');
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        if (effect.source.kind === 'bundle')
          throw new Error('Use an imported tone or a saved native copy.');
        const items = await presetArtwork(
          effect.preset.sha256,
          effect.source.kind === 'owned',
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setBlocks(items);
        const amps = items.filter((b) => b.gear === 'amp' && b.block_id);
        const cabs = items.filter((b) => b.gear === 'cab' && b.block_id);
        if (amps.length === 1) setAmp(amps[0]!.block_id);
        if (cabs.length === 1) setCab(cabs[0]!.block_id);
        if (!amps.length || !cabs.length)
          setError(
            'This tone needs separately classified amp and cab blocks. Keep it whole.',
          );
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(friendlyError(cause, 'read the amp and cab blocks'));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [effect]);
  return (
    <AdjustmentDialog
      title="Separate amp & cab"
      onCancel={onCancel}
      className="stage-split-dialog"
    >
      <div className="space-y-3">
        <p className="text-sm break-words">{effect.name}</p>
        {loading && <Loading label="Reading saved tone…" />}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(['amp', 'cab'] as const).map((role) => (
            <FormField key={role} className="min-w-0">
              {role === 'amp' ? 'Amp block' : 'Cab / IR block'}
              <Select
                value={role === 'amp' ? amp : cab}
                disabled={loading}
                onValueChange={(value) =>
                  (role === 'amp' ? setAmp : setCab)(value)
                }
              >
                <SelectTrigger
                  aria-label={role === 'amp' ? 'Amp block' : 'Cab / IR block'}
                >
                  <SelectValue placeholder={`Choose ${role}`} />
                </SelectTrigger>
                <SelectContent>
                  {blocks
                    .filter((b) => b.gear === role && b.block_id)
                    .map((b) => (
                      <SelectItem key={b.block_id} value={b.block_id}>
                        {b.title}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </FormField>
          ))}
          <FormField className="min-w-0">
            Amp input
            <Select
              value={input}
              onValueChange={(value) => setInput(value as 'left' | 'right')}
            >
              <SelectTrigger aria-label="Amp input">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="left">Left</SelectItem>
                <SelectItem value="right">Right</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <Checkbox
            checked={confirmed}
            onCheckedChange={(checked) => setConfirmed(checked === true)}
            aria-label="Confirm amp-head capture"
          />
          <span>This NAM is an amp-head capture, without a baked-in cab.</span>
        </label>
        <Caption>48 kHz · one amp + mono IR · checked on Play.</Caption>
        {error && (
          <StateNotice kind="error" title="Cannot separate this tone">
            {error}
          </StateNotice>
        )}
        <ActionRow className="sticky bottom-0 bg-card py-2">
          <Button
            disabled={loading || !!error || !amp || !cab || !confirmed}
            onClick={() => onSplit(splitNative(effect, amp, cab, input))}
          >
            Separate
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Keep whole tone
          </Button>
        </ActionRow>
      </div>
    </AdjustmentDialog>
  );
}
