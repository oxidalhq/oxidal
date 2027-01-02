// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { Button } from '../components/ui/button';
import { StableLabel } from '../components/ui/stable-label';
import { Caption } from '../components/ui/text';

export type PathTool = 'align' | 'match';

/**
 * Two tools for paths that play together. Align paths removes the delay
 * between them and turns an upside-down path over. Match paths makes them
 * equally loud. Both listen in the background, so the player hears no gap
 * while they measure.
 */
export function PathTools({
  working,
  disabled,
  note,
  held,
  onRun,
  onUndo,
  onClearDelay,
  children,
}: {
  /** The tool that is listening now. */
  working?: PathTool | null;
  disabled?: boolean;
  /** What the last run changed, or why it changed nothing. */
  note?: string;
  /** The delay saved with these paths, such as "Path 1 waits 0.15 ms". */
  held?: string;
  onRun: (tool: PathTool) => void;
  /** Takes the last run back. */
  onUndo?: () => void;
  onClearDelay?: () => void;
  /** Other actions for these paths, at the end of the row. */
  children?: ReactNode;
}) {
  const tool = (kind: PathTool, label: string, title: string) => (
    <Button
      variant="outline"
      size="sm"
      title={title}
      disabled={disabled || !!working}
      aria-busy={working === kind || undefined}
      onClick={() => onRun(kind)}
    >
      <StableLabel
        value={working === kind ? 'Listening…' : label}
        options={[label, 'Listening…']}
      />
    </Button>
  );
  return (
    <div className="grid min-w-0 gap-1" role="group" aria-label="Path tools">
      <div className="flex flex-wrap items-center gap-1">
        {tool(
          'align',
          'Align paths',
          'Lines the paths up in time, so that they add up instead of cancelling',
        )}
        {tool('match', 'Match paths', 'Makes the paths equally loud')}
        {children}
      </div>
      <div className="flex min-w-0 items-center gap-1" role="status">
        {(working || note) && (
          <Caption className="m-0 min-w-0">
            {working ? 'Plays a test riff that you don’t hear.' : note}
          </Caption>
        )}
        {!working && note && onUndo && (
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={onUndo}
          >
            Undo
          </Button>
        )}
      </div>
      {held && (
        <div className="flex min-w-0 items-center gap-1">
          <Caption className="m-0 min-w-0">{held}</Caption>
          {onClearDelay && (
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled || !!working}
              onClick={onClearDelay}
            >
              Remove delay
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
