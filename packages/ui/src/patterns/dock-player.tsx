import type { ReactNode } from 'react';

import { Button } from '../components/ui/button';

/** The dock owner keeps the mode when the tool moves between zones. */
export function DockPlayer({
  expanded,
  onExpandedChange,
  compact,
  full,
  cued = true,
}: {
  /** Nothing cued: the compact view's own Choose track is the next step, so
   * the full player is not offered. */
  cued?: boolean;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  compact: ReactNode;
  full: ReactNode;
}) {
  const toggle = (
    <Button
      size="sm"
      variant="outline"
      className="justify-self-start"
      onClick={() => onExpandedChange(!expanded)}
    >
      {expanded ? 'Compact player' : 'Open full player'}
    </Button>
  );
  return (
    <div data-slot="dock-player" className="grid min-w-0 content-start gap-4">
      {!expanded && compact}
      {/* Keep the focused button mounted so an overlapping side tool stays behind. */}
      {(cued || expanded) && toggle}
      {expanded && full}
    </div>
  );
}
