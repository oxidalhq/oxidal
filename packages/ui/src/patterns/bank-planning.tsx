// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import { CollapsibleSection } from '../components/ui/collapsible';
import { Caption } from '../components/ui/text';
/** Deliberate preparation between songs. This never starts audio by itself.
 * @see docs/capacity.md#switching-between-prepared-rigs */
export function BankPlanning({
  whole,
  onWhole,
  outside,
  library,
  onLibrary,
  readOrder,
  disabled,
  guide,
  estimateBlock,
  onGuide,
  upcoming,
  onUpcoming,
  report,
}: {
  whole: boolean;
  onWhole: (enabled: boolean) => void;
  outside: { id: string; name: string }[];
  library?: string;
  onLibrary: (id: string) => void;
  readOrder: () => Promise<{ songs: string[]; current?: string }>;
  disabled: boolean;
  guide: boolean;
  estimateBlock?: 'capacity' | 'unsupported' | 'unknown';
  onGuide: (enabled: boolean) => void;
  upcoming?: string[];
  onUpcoming: (value?: string[]) => void;
  report: string;
}) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  async function load() {
    setLoading(true);
    try {
      const { songs, current } = await readOrder();
      onUpcoming(songs);
      setMessage(
        current
          ? 'Using the songs after ' + current + '.'
          : 'Starting at the top of the set list.',
      );
    } catch {
      onUpcoming();
      setMessage('Could not confirm the next songs. Using bank order.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <>
      <CollapsibleSection title="Plan the next restart">
        <div className="grid gap-2">
          <Caption>
            Pins come first. Choose set-list order to prioritise upcoming rigs
            already in this bank. Refresh after song changes. Nothing loads
            until you confirm a restart.
          </Caption>
          <Button
            variant="outline"
            aria-pressed={whole}
            disabled={disabled || loading}
            onClick={() => onWhole(!whole)}
          >
            Prepare whole bank
          </Button>
          {outside.length > 0 && (
            <label className="grid gap-1 text-sm">
              Extra Library preset
              <select
                className="min-h-touch w-full min-w-0 rounded-md border bg-background px-2"
                disabled={disabled || loading}
                value={library ?? ''}
                onChange={(e) => onLibrary(e.target.value)}
              >
                <option value="">None</option>
                {outside.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!whole && (
            <>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  aria-pressed={!upcoming}
                  disabled={disabled || loading}
                  onClick={() => {
                    onUpcoming();
                    setMessage('');
                  }}
                >
                  Bank order
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  aria-pressed={!!upcoming}
                  disabled={disabled || loading}
                  onClick={() => void load()}
                >
                  {loading
                    ? 'Reading songs…'
                    : upcoming
                      ? 'Refresh set-list order'
                      : 'Use set-list order'}
                </Button>
              </div>
              {message && <Caption role="status">{message}</Caption>}
              <Button
                size="sm"
                variant="outline"
                aria-pressed={guide}
                disabled={disabled}
                onClick={() => onGuide(!guide)}
              >
                Use Pi 5 rehearsal estimate
              </Button>
            </>
          )}
          <Caption>
            {whole
              ? 'All available bank rigs will be requested. Check readiness after restarting.'
              : guide
                ? 'Estimates use the buffer size and model and effect counts. Memory, active tails and actual DSP time can change what fits. Test before playing live.'
                : 'Reuse the prepared group. A new plan starts with up to four other rigs.'}
          </Caption>
          <Caption role="status">{report}</Caption>
        </div>
      </CollapsibleSection>
      {guide && estimateBlock && (
        <Caption role="status">
          {estimateBlock === 'unsupported'
            ? 'There is no Pi 5 estimate for this sample rate and buffer.'
            : estimateBlock === 'unknown'
              ? 'The playing rig is missing from the Library, so its load cannot be estimated.'
              : 'No other bank rig fits alongside the playing rig in this estimate. Try a lighter rig.'}{' '}
          Turn off the Pi 5 rehearsal estimate in “Plan the next restart” to use
          default preparation.
        </Caption>
      )}
    </>
  );
}
