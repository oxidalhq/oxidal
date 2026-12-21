// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowClockwise,
  ArrowCounterClockwise,
  FloppyDisk,
} from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import { Button } from '../components/ui/button';

export function RigEditHistory({
  undo,
  redo,
  disabled,
  preset = false,
}: {
  undo?: () => void;
  redo?: () => void;
  disabled?: boolean;
  preset?: boolean;
}) {
  if (!preset && !undo && !redo) return null;
  return (
    <div role="group" aria-label="Edit history" className="flex">
      <Button
        variant="ghost"
        size={preset ? 'icon' : 'icon-sm'}
        aria-label={preset ? 'Undo' : 'Undo edit'}
        title={preset ? 'Undo rig edit' : 'Undo the last change (⌘Z or Ctrl+Z)'}
        disabled={disabled || !undo}
        onClick={undo}
      >
        <ArrowCounterClockwise aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size={preset ? 'icon' : 'icon-sm'}
        aria-label={preset ? 'Redo' : 'Redo edit'}
        title={
          preset
            ? 'Redo rig edit'
            : 'Redo the change you undid (⇧⌘Z or Ctrl+Shift+Z)'
        }
        disabled={disabled || !redo}
        onClick={redo}
      >
        <ArrowClockwise aria-hidden="true" />
      </Button>
    </div>
  );
}

// Only the active editor owns these actions. Saving includes the entire preset.
export function PresetActions({
  undo,
  redo,
  save,
  compact,
  showHistory = true,
  children,
}: {
  undo?: () => void;
  redo?: () => void;
  save?: { label: string; title?: string; onClick?: () => void };
  compact?: boolean;
  showHistory?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label="Preset actions"
      data-slot="preset-actions"
      className="flex shrink-0 items-center [&_button]:h-touch [&_button]:min-w-touch"
    >
      {showHistory && <RigEditHistory preset undo={undo} redo={redo} />}
      {children}
      {save && (
        <Button
          variant="ghost"
          size={compact ? 'icon' : 'sm'}
          title={save.title ?? save.label}
          aria-label={save.label}
          disabled={!save.onClick}
          onClick={save.onClick}
        >
          <FloppyDisk />
          {!compact && save.label}
        </Button>
      )}
    </div>
  );
}
