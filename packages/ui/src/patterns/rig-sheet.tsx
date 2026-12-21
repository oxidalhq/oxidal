// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { SidebarSimple } from '@phosphor-icons/react';
import { type ReactNode, useEffect } from 'react';

import { Button } from '../components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '../components/ui/sheet';
import { CompactWorkspace } from '../lib/use-media';

// A temporary workspace closes through the same guard for Escape, scrim,
// swipe and Close. Moving it into a side dock is an explicit choice.
export function RigSheet({
  title,
  onClose,
  onDock,
  children,
}: {
  title: string;
  onClose: () => void;
  onDock?: (side: 'left' | 'right') => void;
  children: ReactNode;
}) {
  const change = (open: boolean) => {
    if (!open) onClose();
  };
  // The sheet opens from a link or reading rather than its own trigger, so
  // closing it returns focus to whatever opened it when that is still there.
  useEffect(() => {
    const opener = document.activeElement;
    return () => {
      requestAnimationFrame(() => {
        if (
          opener instanceof HTMLElement &&
          opener !== document.body &&
          opener.isConnected &&
          (document.activeElement === document.body || !document.activeElement)
        )
          opener.focus();
      });
    };
  }, []);
  return (
    <Sheet open onOpenChange={change}>
      <SheetContent
        side="right"
        onOpenChange={change}
        className="w-full pt-[var(--safe-top)] md:w-[min(49rem,78vw)]"
      >
        <SheetHeader
          title={title}
          closeLabel={'Close ' + title}
          actions={
            onDock &&
            (['left', 'right'] as const).map((side) => (
              <Button
                key={side}
                variant="ghost"
                size="icon"
                aria-label={'Dock ' + title + ' ' + side}
                title={'Dock ' + side}
                onClick={() => onDock(side)}
              >
                <SidebarSimple
                  className={side === 'right' ? 'rotate-180' : undefined}
                />
              </Button>
            ))
          }
        />
        <SheetBody className="min-w-0 grid-cols-[minmax(0,1fr)] overflow-x-hidden pb-[calc(1rem+var(--safe-bottom))]">
          <CompactWorkspace.Provider value>
            {children}
          </CompactWorkspace.Provider>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
