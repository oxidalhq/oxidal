// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { MusicNotes } from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import { Caption } from '../components/ui/text';

/**
 * Cues the backing mix linked to a preset or a set entry. A header shows a
 * quiet button beside Gig Mode, and nothing once the mix is cued, because the
 * player shows it. Lists show a row with the mix's name.
 * @see docs/interface.md
 */
export function BackingCue({
  title,
  cued = false,
  available = true,
  disabled = false,
  compact = false,
  error,
  onCue,
}: {
  /** The mix's name. */
  title: string;
  /** The player holds this mix already. */
  cued?: boolean;
  /** False when the linked mix is no longer on the device. */
  available?: boolean;
  disabled?: boolean;
  /** The header's button. Its error belongs in a notice. */
  compact?: boolean;
  error?: string;
  onCue: () => void;
}) {
  if (compact)
    return cued ? null : (
      <Button
        size="xs"
        variant="ghost"
        aria-label={
          available ? `Cue backing: ${title}` : 'Backing mix unavailable'
        }
        title={available ? title : undefined}
        disabled={disabled || !available}
        onClick={onCue}
      >
        <MusicNotes aria-hidden="true" />
        {available ? 'Cue backing' : 'Backing mix unavailable'}
      </Button>
    );
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3 text-sm [&>svg]:size-4 [&>svg]:shrink-0"
      data-missing={!available || undefined}
    >
      <MusicNotes aria-hidden="true" />
      <span className="min-w-0 flex-1 font-semibold break-words">
        <Caption as="span">Backing </Caption>
        {title}
      </span>
      <Button
        variant="outline"
        disabled={disabled || !available || cued}
        onClick={onCue}
      >
        {cued ? 'Cued' : 'Cue backing'}
      </Button>
      {error && (
        <Caption as="span" role="alert">
          {error}
        </Caption>
      )}
    </div>
  );
}
