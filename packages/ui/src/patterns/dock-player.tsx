// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useEffect, useRef } from 'react';

import { Button } from '../components/ui/button';

/** The dock owner keeps the mode when the tool moves between zones. */
export function DockPlayer({
  expanded,
  onExpandedChange,
  compact,
  full,
  cued = true,
}: {
  /** Nothing cued: the compact view offers the full player beside its
   * Choose track, so this toggle waits until something is cued. */
  cued?: boolean;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  compact: ReactNode;
  full: ReactNode;
}) {
  // Opening from the compact view's own button unmounts it; keep focus in
  // the dock so it stays in front of an overlapping side tool.
  const toggleRef = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const wasExpanded = useRef(expanded);
  useEffect(() => {
    const changed = expanded !== wasExpanded.current;
    wasExpanded.current = expanded;
    if (!changed || document.activeElement !== document.body) return;
    // Closing leaves the compact view's own full-player button when nothing
    // is cued; otherwise this toggle stays.
    const target =
      toggleRef.current ??
      root.current?.querySelector<HTMLElement>('[data-full-player]');
    target?.focus();
  }, [expanded]);
  const toggle = (
    <Button
      ref={toggleRef}
      size="sm"
      variant="outline"
      className="justify-self-start"
      onClick={() => onExpandedChange(!expanded)}
    >
      {expanded ? 'Compact player' : 'Open full player'}
    </Button>
  );
  return (
    <div
      ref={root}
      data-slot="dock-player"
      className="grid min-w-0 content-start gap-4"
    >
      {!expanded && compact}
      {/* Keep the focused button mounted so an overlapping side tool stays behind. */}
      {(cued || expanded) && toggle}
      {expanded && full}
    </div>
  );
}
