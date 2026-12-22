// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
} from '../components/ui/sheet';
import { Switch } from '../components/ui/switch';
import { BUFFER_SIZES } from '../lib/buffer-sizes';
import { RigOptimise } from './rig-optimise';

export type ProcessingChoice = {
  enabled: boolean;
  nam_size?: number;
  oversampling?: number;
  target_frames?: number;
  instances?: Record<
    string,
    { oversampling?: number; blocks?: Record<string, number> }
  >;
};
export type ProcessingInstance = {
  id: string;
  name: string;
  rate?: string;
  blocks: { id: string; name: string; size: number }[];
};
/** One offline test. Candidate 0 is the saved rig; the rest are alternatives. */
export type ScreenRequest = {
  kind: 'rig' | 'bank';
  strategy: 'preserve_tone' | 'balanced' | 'low_latency';
  locks: { size: boolean; rate: boolean; buffer: boolean };
  target_frames: number;
  candidate: number;
};
export type ScreenResult = {
  candidate: number;
  /** How many candidates there are, counting the saved rig. */
  total: number;
  processing: ProcessingChoice;
  rows: {
    revision: string;
    scene: string | null;
    from: string | null;
    blocks: number;
    p95_us: number;
    peak_us: number;
    late: number;
    invalid: number;
    peak_dbfs: number;
    lufs: number | null;
  }[];
};
const sizes = [
  [0, 'Lite'],
  [1, 'Full'],
] as const;
const rates = [
  [2, '2×'],
  [4, '4×'],
  [8, '8×'],
] as const;
function Choice({
  label,
  value,
  options,
  change,
  inherit = 'Inherit',
}: {
  label: string;
  value?: number;
  options: readonly (readonly [number, string])[];
  change: (value: number | undefined) => void;
  inherit?: string;
}) {
  return (
    <Select
      value={value === undefined ? 'inherit' : String(value)}
      onValueChange={(next) =>
        change(next === 'inherit' ? undefined : Number(next))
      }
    >
      <SelectTrigger aria-label={label} className="w-32">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="inherit">{inherit}</SelectItem>
        {options.map(([id, text]) => (
          <SelectItem key={id} value={String(id)}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
const sizeName = (size: number) =>
  size === 0 ? 'Lite' : size === 1 ? 'Full' : Math.round(size * 100) + '%';

/** Session changes go through the existing Audio settings confirmation.
 * @see docs/performance.md */
export function RigPerformance({
  initial,
  defaults,
  instances,
  stream,
  blocked,
  apply,
  close,
  audio,
  screen,
  screenRevision,
  bankNames,
}: {
  initial: ProcessingChoice;
  defaults?: {
    nam_size: number;
    multi_core: boolean;
    parameters: Record<string, number>;
  } | null;
  instances: ProcessingInstance[];
  stream?: {
    period_frames: number;
    sample_rate: number;
    periods: number;
  } | null;
  blocked?: string;
  apply: (choice: ProcessingChoice) => void;
  close: () => void;
  audio: () => void;
  /** Tests one candidate offline. Without it, Optimise is hidden. */
  screen?: (
    request: ScreenRequest,
    signal: AbortSignal,
  ) => Promise<ScreenResult>;
  screenRevision?: string;
  /** Rig names by revision, for bank results. */
  bankNames?: Record<string, string>;
}) {
  const [draft, set] = useState(initial);
  const [test, setTest] = useState<AbortController | null>(null);
  // Offline results only hold for the rig and stream they were measured on.
  const basis = JSON.stringify([
    screenRevision,
    blocked,
    bankNames,
    initial,
    instances,
    stream && [stream.period_frames, stream.periods, stream.sample_rate],
  ]);
  const [tested, setTested] = useState({ basis, previewed: false });
  if (tested.basis !== basis) {
    setTested({ basis, previewed: false });
    setTest(null);
    if (tested.previewed) set(initial);
  }
  useEffect(() => () => test?.abort(), [test]);
  const running = !!test;
  const stop = () => {
    test?.abort();
    setTest(null);
  };
  const dismiss = () => {
    stop();
    close();
  };
  const count = instances.reduce((sum, row) => sum + row.blocks.length, 0);
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft);
  const enabled = draft.enabled;
  const target = draft.target_frames;
  const factor = defaults?.parameters.osFactor;
  const deviceRate =
    defaults?.parameters.osEnabled === 1
      ? factor === 0
        ? 2
        : factor === 0.5
          ? 4
          : factor === 1
            ? 8
            : undefined
      : undefined;
  const exceptions = instances.reduce(
    (total, row) =>
      total +
      row.blocks.filter(
        (block) => draft.instances?.[row.id]?.blocks?.[block.id] !== undefined,
      ).length,
    0,
  );
  const changeInstance = (
    id: string,
    update: NonNullable<ProcessingChoice['instances']>[string],
  ) => {
    const choices = { ...draft.instances };
    const blocks = Object.fromEntries(
      Object.entries(update.blocks ?? {}).filter(
        ([, size]) => size !== undefined,
      ),
    );
    if (update.oversampling === undefined && !Object.keys(blocks).length)
      delete choices[id];
    else
      choices[id] = {
        oversampling: update.oversampling,
        blocks: Object.keys(blocks).length ? blocks : undefined,
      };
    set({
      ...draft,
      instances: Object.keys(choices).length ? choices : undefined,
    });
  };
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <SheetContent
        onOpenChange={(open) => {
          if (!open) dismiss();
        }}
      >
        <SheetHeader
          title="Rig performance"
          description="Changes apply to this rig only."
        />
        <SheetBody className="text-sm">
          <section className="grid gap-2 border-b border-border pb-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Audio session</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  stop();
                  audio();
                }}
              >
                Audio settings
              </Button>
            </div>
            <div className="font-mono">
              {stream
                ? stream.sample_rate / 1000 +
                  ' kHz · ' +
                  stream.period_frames +
                  ' frames × ' +
                  stream.periods +
                  ' · ' +
                  ((stream.period_frames * 1000) / stream.sample_rate).toFixed(
                    2,
                  ) +
                  ' ms per period'
                : 'Audio stopped'}
            </div>
            <fieldset
              disabled={running}
              className="flex min-w-0 items-center justify-between disabled:[&_button]:pointer-events-none"
            >
              Target buffer
              <Choice
                label="Target buffer"
                value={target}
                options={BUFFER_SIZES.map((n) => [n, n + ' frames'] as const)}
                inherit="Session"
                change={(target_frames) => set({ ...draft, target_frames })}
              />
            </fieldset>
            <p className="text-muted-foreground">
              {target && target !== stream?.period_frames
                ? 'Use Audio settings to check this size on your interface. '
                : ''}
              The target is a reminder. All rigs share the active buffer.
            </p>
          </section>
          {screen && (
            <RigOptimise
              basis={basis}
              screen={screen}
              saved={initial}
              draft={draft}
              stream={stream}
              blocked={blocked}
              bankNames={bankNames}
              test={test}
              setTest={setTest}
              cancel={stop}
              preview={(processing) => {
                set({ ...processing, target_frames: target });
                setTested({ basis, previewed: true });
              }}
            />
          )}
          {!!instances.length && (
            <fieldset
              disabled={running}
              className="grid min-w-0 gap-4 disabled:[&_button]:pointer-events-none"
            >
              {defaults ? (
                <section className="grid gap-2 border-b border-border pb-3">
                  <h3 className="font-semibold">Device defaults</h3>
                  <span className="text-muted-foreground">
                    {sizeName(defaults.nam_size)} ·{' '}
                    {deviceRate
                      ? deviceRate + '×'
                      : defaults.parameters.osEnabled === 0
                        ? 'Oversampling off'
                        : 'Unknown rate'}{' '}
                    · Multi-core {defaults.multi_core ? 'on' : 'off'}
                  </span>
                  {deviceRate &&
                  sizes.some(([size]) => size === defaults.nam_size) ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="justify-self-start"
                      onClick={() =>
                        set({
                          ...draft,
                          enabled: true,
                          nam_size: count ? defaults.nam_size : undefined,
                          oversampling: deviceRate,
                        })
                      }
                    >
                      Copy defaults to rig
                    </Button>
                  ) : (
                    <p>
                      Choose a supported rate and size below to override this
                      rig.
                    </p>
                  )}
                </section>
              ) : (
                defaults === null && <p>Device defaults unavailable.</p>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">Override rig settings</span>
                <Switch
                  aria-label="Override rig settings"
                  checked={enabled}
                  onCheckedChange={(enabled) => set({ ...draft, enabled })}
                />
              </div>
              {enabled && (
                <>
                  {!!count && (
                    <div className="flex items-center justify-between">
                      A2 size
                      <Choice
                        label="Rig A2 size"
                        options={sizes}
                        value={draft.nam_size}
                        change={(nam_size) => set({ ...draft, nam_size })}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    Oversampling
                    <Choice
                      label="Rig oversampling"
                      options={rates}
                      value={draft.oversampling}
                      change={(oversampling) => set({ ...draft, oversampling })}
                    />
                  </div>
                </>
              )}
              <p className="text-muted-foreground">
                {enabled
                  ? 'Inherit uses the next setting up, then the saved tone. Individual choices below take priority over rig and copied defaults. Blocks in the same instance share one rate.'
                  : 'The rig uses its saved settings. Turning the override off keeps your choices for later.'}
              </p>
              <section className="grid gap-2">
                <h3 className="font-semibold">
                  {count} adjustable {count === 1 ? 'model' : 'models'}
                </h3>
                {enabled && count > 0 && (
                  <p className="text-muted-foreground">
                    {count - exceptions} follow the rig · {exceptions} with
                    their own size
                  </p>
                )}
                {instances.map((row) => {
                  const choice = draft.instances?.[row.id];
                  const rate = enabled
                    ? (choice?.oversampling ?? draft.oversampling)
                    : undefined;
                  return (
                    <details
                      key={row.id}
                      className="min-w-0 border-t border-border py-2"
                    >
                      <summary className="cursor-pointer py-1 break-words">
                        {row.name}
                        <span className="ml-2 font-mono text-muted-foreground">
                          {row.rate ?? 'Unknown'}
                          {rate && row.rate !== rate + '×'
                            ? ' → ' + rate + '×'
                            : ''}
                        </span>
                      </summary>
                      <div className="grid gap-3 py-2">
                        {enabled && (
                          <div className="flex items-center justify-between">
                            Instance rate
                            <Choice
                              label={row.name + ' oversampling'}
                              value={choice?.oversampling}
                              options={rates}
                              change={(oversampling) =>
                                changeInstance(row.id, {
                                  ...choice,
                                  oversampling,
                                })
                              }
                            />
                          </div>
                        )}
                        {!row.blocks.length && (
                          <p>Model size unavailable or fixed.</p>
                        )}
                        {row.blocks.map((block) => {
                          const override = choice?.blocks?.[block.id];
                          const proposed = enabled
                            ? (override ?? draft.nam_size)
                            : undefined;
                          return (
                            <div
                              key={block.id}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="min-w-0 break-words">
                                {block.name}
                                <span className="block font-mono text-muted-foreground">
                                  {sizeName(block.size)}
                                  {proposed !== undefined &&
                                  proposed !== block.size
                                    ? ' → ' + sizeName(proposed)
                                    : ''}
                                </span>
                              </span>
                              {enabled && (
                                <Choice
                                  label={block.name + ' size'}
                                  options={sizes}
                                  value={override}
                                  change={(size) => {
                                    const blocks = { ...choice?.blocks };
                                    if (size === undefined)
                                      delete blocks[block.id];
                                    else blocks[block.id] = size;
                                    changeInstance(row.id, {
                                      ...choice,
                                      blocks,
                                    });
                                  }}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  );
                })}
              </section>
            </fieldset>
          )}
          {blocked && <p role="status">{blocked}</p>}
          {!blocked && dirty && (
            <p role="status">
              Applying reloads the working rig and briefly interrupts audio. Use
              Undo to return to the previous version.
            </p>
          )}
        </SheetBody>
        <SheetFooter>
          <Button
            variant="ghost"
            disabled={running}
            onClick={() => set({ enabled: false, target_frames: target })}
          >
            Clear overrides
          </Button>
          <Button variant="outline" onClick={dismiss}>
            Cancel
          </Button>
          <Button
            disabled={!!blocked || !dirty || running}
            onClick={() => apply(draft)}
          >
            Apply to rig
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
