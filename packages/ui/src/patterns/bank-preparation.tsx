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
  onConfirm,
  status,
  error,
}: {
  disabled: boolean;
  canPrepare: boolean;
  planned?: string[];
  onConfirm: (action: 'prepare' | 'matchAndPrepare' | 'levels') => void;
  status?: string;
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
            Missing or outdated levels require a silent render. This can take
            several minutes and cause dropouts while you play. Run it during
            rehearsal.
          </p>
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
