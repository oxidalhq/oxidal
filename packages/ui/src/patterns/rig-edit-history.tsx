import { ArrowClockwise, ArrowCounterClockwise } from '@phosphor-icons/react';

import { Button } from '../components/ui/button';

export function RigEditHistory({
  undo,
  redo,
  disabled,
}: {
  undo?: () => void;
  redo?: () => void;
  disabled?: boolean;
}) {
  if (!undo && !redo) return null;
  return (
    <div role="group" aria-label="Edit history" className="flex">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Undo edit"
        title="Undo the last change (⌘Z or Ctrl+Z)"
        disabled={disabled || !undo}
        onClick={undo}
      >
        <ArrowCounterClockwise aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Redo edit"
        title="Redo the change you undid (⇧⌘Z or Ctrl+Shift+Z)"
        disabled={disabled || !redo}
        onClick={redo}
      >
        <ArrowClockwise aria-hidden="true" />
      </Button>
    </div>
  );
}
