// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { GearSix } from '@phosphor-icons/react';
import { type ReactNode, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import {
  labelSizes,
  setAutoDiscard,
  setSideLabels,
  useAutoDiscard,
  useSideLabels,
} from '../lib/rig-preferences';

type PreferencesProps = {
  children?: ReactNode;
  resource?: {
    state: string;
    timing: { text: string; over: boolean } | null;
    sceneName?: string | null;
    offset: number | null;
    presetXruns: number | null;
    silentOutput: boolean;
  } | null;
};
/** @see docs/interface.md */
export function RigPreferences({ resource, children }: PreferencesProps) {
  const discard = useAutoDiscard();
  const { name, percent } = useSideLabels();
  return (
    <div className="grid gap-4 text-sm">
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-medium">When switching presets</legend>
        <div className="flex gap-1">
          {['Ask', 'Auto-discard'].map((label, i) => (
            <Button
              key={label}
              className="flex-1"
              variant={discard === !!i ? 'default' : 'outline'}
              aria-pressed={discard === !!i}
              onClick={() => setAutoDiscard(!!i)}
            >
              {label}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Auto-discard drops unsaved edits when you open another preset. This
          choice stays on in this browser until you select Ask.
        </p>
      </fieldset>
      <label className="flex items-center justify-between gap-2 font-medium">
        Side labels
        <select
          className="rounded-md border bg-background p-2 text-sm"
          value={name}
          onChange={(e) =>
            setSideLabels(
              e.target.value === 'Custom' ? String(percent) : e.target.value,
            )
          }
        >
          {[...Object.keys(labelSizes), 'Custom'].map((size) => (
            <option key={size}>{size}</option>
          ))}
        </select>
      </label>
      {name === 'Custom' && (
        <label className="flex items-center gap-3">
          <input
            className="min-w-0 flex-1 accent-brand"
            type="range"
            aria-label="Custom side label size"
            min={100}
            max={200}
            step={5}
            value={percent}
            onChange={(e) => setSideLabels(e.target.value)}
          />
          {percent}%
        </label>
      )}
      <p className="text-xs text-muted-foreground">
        Sizes the side readings and vertical tool tabs. Readings fit the
        available height. Saved in this browser.
      </p>
      {resource?.state === 'live' && (
        <section
          aria-label="Live rig readings"
          className="grid gap-1 text-xs tabular-nums"
        >
          {resource.timing && (
            <p className={resource.timing.over ? 'text-brand' : ''}>
              Time used per audio block · {resource.timing.text}
              {resource.timing.over ? ' · Too much for this buffer' : ''}
            </p>
          )}
          {resource.presetXruns != null && (
            <p>Dropouts since this preset started · {resource.presetXruns}</p>
          )}
          {resource.offset != null && (
            <p>
              {resource.sceneName ?? 'Preset'} ·{' '}
              {resource.offset > 0 ? '+' : ''}
              {resource.offset.toFixed(1)} dB (Even out and boosts)
            </p>
          )}
          {resource.silentOutput && (
            <p role="status">
              Input detected, output silent. Check mute, the gate and path
              levels.
            </p>
          )}
        </section>
      )}
      {children}
    </div>
  );
}

export function RigPreferencesButton(props: PreferencesProps) {
  const discard = useAutoDiscard();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          aria-label={
            discard ? 'Auto-discard · Rig preferences' : 'Ask · Rig preferences'
          }
          title="Preset switching, spillover and side labels"
          className={discard ? 'text-brand' : ''}
        >
          <GearSix />
          {discard ? 'Auto-discard' : 'Ask'}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        className="max-h-[75dvh] w-[min(20rem,90vw)] overflow-auto"
      >
        <RigPreferences {...props} />
      </PopoverContent>
    </Popover>
  );
}

/** @see docs/mixed-engine.md#spillover-and-scene-blend */
export function RigSpillover({
  preserve,
  blocked,
  apply,
}: {
  preserve: boolean;
  blocked?: string;
  apply: (preserve: boolean) => void;
}) {
  const [pending, setPending] = useState(false);
  const selected = pending ? !preserve : preserve;
  return (
    <fieldset className="grid gap-2 border-t border-border pt-3">
      <legend className="pr-2 font-medium">Rig spillover</legend>
      <p className="text-xs text-muted-foreground">
        When leaving this rig for another prepared rig in Gapless Bank
      </p>
      <div className="flex gap-1">
        {['Cut', 'Preserve'].map((label, index) => (
          <Button
            key={label}
            className="flex-1"
            variant={selected === !!index ? 'default' : 'outline'}
            aria-pressed={selected === !!index}
            disabled={!!blocked}
            onClick={() => setPending(preserve !== !!index)}
          >
            {label}
          </Button>
        ))}
      </div>
      <p className="text-xs">
        {selected
          ? 'Delay and reverb ring out over the next rig. Long tails use extra DSP.'
          : 'The previous sound ends with the bank crossfade.'}
      </p>
      {blocked ? (
        <p role="status" className="text-xs text-muted-foreground">
          {blocked}
        </p>
      ) : (
        pending && (
          <>
            <p className="text-xs" role="status">
              Audio restarts briefly. Save the working copy and prepare it in
              the bank to use this change.
            </p>
            <div className="flex flex-wrap gap-1">
              <Button
                size="sm"
                onClick={() => {
                  setPending(false);
                  apply(selected);
                }}
              >
                Apply and reload
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPending(false)}
              >
                Cancel
              </Button>
            </div>
          </>
        )
      )}
    </fieldset>
  );
}
