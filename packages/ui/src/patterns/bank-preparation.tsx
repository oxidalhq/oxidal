// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { useConfirm } from '../components/ui/confirm';
import { Caption, Label } from '../components/ui/text';

/** Preparing can restart audio. Measuring a bank on its own never requests a restart. */
export function BankPreparation({
  disabled,
  canPrepare,
  planned,
  loads,
  whole,
  onWhole,
  onConfirm,
  status,
  onLoadNow,
  error,
}: {
  disabled: boolean;
  canPrepare: boolean;
  planned?: string[];
  /** How many of the bank's presets a restart loads, the playing one included. */
  loads?: { count: number; total: number };
  /** Load every preset in the bank instead of the first few. */
  whole?: boolean;
  onWhole?: (enabled: boolean) => void;
  onConfirm: (action: 'prepare' | 'matchAndPrepare' | 'levels') => void;
  status?: string;
  /** While levels are measured before a load: load without waiting for them. */
  onLoadNow?: () => void;
  error?: string;
}) {
  const { ask, dialog } = useConfirm();
  async function review(restart: boolean) {
    let match = true;
    const confirmed = await ask({
      title: restart ? 'Prepare & restart audio?' : 'Even out bank?',
      body: (
        <div className="grid gap-2">
          {restart && (
            <>
              {loads && (
                <p className="font-medium">
                  {loads.count < loads.total
                    ? `Loads ${loads.count} of the ${loads.total} presets in this bank.`
                    : `Loads all ${loads.total} presets in this bank.`}
                  {loads.count < loads.total && onWhole && !whole && (
                    <span className="font-normal">
                      {' '}
                      To load them all, cancel and turn on Prepare whole bank.
                    </span>
                  )}
                </p>
              )}
              <p>
                Audio stops briefly. The playing rig keeps its current settings.
                Save edits on any rig leaving the prepared group first.
              </p>
              {!!planned?.length && (
                <div>
                  <p className="font-medium">
                    To prepare alongside the current rig
                  </p>
                  <ul className="ml-5 list-disc [overflow-wrap:anywhere]">
                    {planned.map((name, i) => (
                      <li key={i}>{name}</li>
                    ))}
                  </ul>
                </div>
              )}
              <Label className="flex items-center text-foreground">
                <Checkbox
                  defaultChecked
                  onCheckedChange={(value) => {
                    match = value === true;
                  }}
                />
                Even out levels before restarting
              </Label>
            </>
          )}
          <p>
            {restart
              ? 'Even out checks the planned rigs and the playing rig if it belongs to this bank.'
              : 'Even out checks all saved rigs and scenes in this bank without restarting audio.'}
          </p>
          <p>
            Missing or outdated levels require a silent render of up to 30
            seconds for each scene. A large bank can take most of an hour and
            cause dropouts while you play. Run it during rehearsal.
          </p>
          {restart && (
            <p>
              The bank loads after that. You can stop measuring and load at any
              time, or clear the box to load straight away.
            </p>
          )}
        </div>
      ),
      confirm: restart ? 'Prepare & restart' : 'Even out bank',
    });
    if (confirmed)
      onConfirm(!restart ? 'levels' : match ? 'matchAndPrepare' : 'prepare');
  }
  return (
    <>
      {dialog}
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() => void review(false)}
      >
        Even out bank…
      </Button>
      {onWhole && (
        <Button
          variant="outline"
          aria-pressed={!!whole}
          disabled={disabled}
          onClick={() => onWhole(!whole)}
        >
          Prepare whole bank
        </Button>
      )}
      {canPrepare && (
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => void review(true)}
        >
          Prepare &amp; restart audio…
        </Button>
      )}
      {status && (
        <Caption role="status" className="basis-full [overflow-wrap:anywhere]">
          {status}
        </Caption>
      )}
      {onLoadNow && (
        <div className="flex basis-full flex-wrap items-center gap-2">
          <Button variant="outline" onClick={onLoadNow}>
            Load now without evening out
          </Button>
          <Caption className="min-w-0 flex-1 basis-48">
            The bank loads when all levels are measured. Levels measured so far
            are kept.
          </Caption>
        </div>
      )}
      {error && (
        <Caption
          role="alert"
          className="basis-full [overflow-wrap:anywhere] text-danger-ink"
        >
          {error}
        </Caption>
      )}
    </>
  );
}
