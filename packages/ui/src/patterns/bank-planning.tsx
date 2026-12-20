import { useState } from 'react';

import { Button } from '../components/ui/button';
import { Caption } from '../components/ui/text';
/** Deliberate preparation between songs. This never starts audio by itself.
 * @see docs/capacity.md#switching-between-prepared-rigs */
export function BankPlanning({
  readOrder,
  disabled,
  guide,
  onGuide,
  upcoming,
  onUpcoming,
  report,
}: {
  readOrder: () => Promise<{ songs: string[]; current?: string }>;
  disabled: boolean;
  guide: boolean;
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
    <details className="text-sm">
      <summary className="cursor-pointer py-2 font-medium">
        Plan the next restart
      </summary>
      <div className="grid gap-2">
        <Caption>
          Pins come first. Choose set-list order to prioritise upcoming rigs
          already in this bank. Refresh after song changes. Nothing loads until
          you confirm a restart.
        </Caption>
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
        <Caption>
          {guide
            ? 'Estimates use the buffer size and model and effect counts. Memory, active tails and actual DSP time can change what fits. Test before playing live.'
            : 'Default preparation requests up to four other rigs.'}
        </Caption>
        <Caption role="status">{report}</Caption>
      </div>
    </details>
  );
}
