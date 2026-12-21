// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { WarningCircle } from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import { ActionRow } from '../components/ui/form-layout';

type Props = {
  error?: string | null;
  /** One quiet line of guidance, such as what the rig asks of this device. */
  advice?: string | null;
  busy: boolean;
  onRetry: () => void;
  onAudioSetup?: () => void;
};

export function FocusAudioRecovery({
  error,
  advice,
  busy,
  onRetry,
  onAudioSetup,
}: Props) {
  const native = /native load failed|native runtime exceeded bounds/i.test(
    error ?? '',
  );
  const deadline = /deadline missed|buffer underrun|xrun/i.test(error ?? '');
  return (
    <div className="pointer-events-none fixed inset-0 z-30 grid place-items-center p-4">
      <section
        aria-label="Audio recovery"
        role="region"
        className="shadow-lg pointer-events-auto grid max-h-[calc(100dvh-2rem)] w-full max-w-md min-w-0 grid-rows-[minmax(0,1fr)_auto] overflow-hidden rounded-xl border border-border bg-card text-card-foreground"
      >
        <div className="grid min-h-0 gap-3 overflow-y-auto overscroll-contain p-5">
          <div role="alert" className="grid gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <WarningCircle
                aria-hidden
                className="size-5 shrink-0 text-brand"
              />
              Audio stopped
            </div>
            <p className="text-sm">
              {native
                ? 'A TONE3000 block could not load. Check that the preset includes its NAM captures and cab IRs.'
                : deadline
                  ? 'Audio processing fell behind. Try a larger buffer in Audio settings.'
                  : 'The audio engine stopped. Your rig is still open.'}
            </p>
          </div>
          {advice && (
            <p className="m-0 text-sm text-muted-foreground">{advice}</p>
          )}
          {error && (
            <details className="min-w-0 text-sm text-muted-foreground">
              <summary className="min-h-11 w-fit cursor-pointer content-center rounded-md focus-visible:outline-1! focus-visible:outline-offset-2 focus-visible:outline-brand!">
                Technical details
              </summary>
              <p className="font-mono text-xs wrap-anywhere">{error}</p>
            </details>
          )}
        </div>
        <div className="border-t border-border p-3">
          <ActionRow>
            <Button disabled={busy} onClick={onRetry}>
              Retry audio
            </Button>
            {onAudioSetup && (
              <Button variant="ghost" onClick={onAudioSetup}>
                Audio settings
              </Button>
            )}
          </ActionRow>
        </div>
      </section>
    </div>
  );
}
