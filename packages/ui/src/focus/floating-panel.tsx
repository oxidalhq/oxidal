// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUp,
  Crosshair,
  DotsSix,
  DotsThree,
  PushPin,
  SlidersHorizontal,
  X,
} from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { type PanelPosition, usePanelDrag } from '../lib/use-panel-drag';

export type Placement = 'below' | 'left' | 'right' | PanelPosition;
type Tab = { id: string; title: string };
type Props = {
  children: ReactNode;
  placement: Placement;
  place: (next: Placement) => void;
  tabs: Tab[];
  active: string;
  grouped: boolean;
  toggleGroup: () => void;
  select: (id: string) => void;
  move: (delta: number) => void;
  togglePin: () => void;
  hide: () => void;
  reset: () => void;
  phone: boolean;
  label: string;
  order: number;
  total: number;
  close: () => void;
  enter: () => void;
  leave: () => void;
  locate: () => void;
  folded: boolean;
  scope?: ReactNode;
  actions?: ReactNode;
  personal?: boolean;
};

export function FloatingPanel({
  children,
  placement,
  place,
  tabs,
  active,
  grouped,
  toggleGroup,
  select,
  move,
  togglePin,
  hide,
  reset,
  phone,
  label,
  order,
  total,
  close,
  enter,
  leave,
  locate,
  folded,
  scope,
  actions,
  personal,
}: Props) {
  const position = phone ? 'below' : placement;
  const { panel, style, handle } = usePanelDrag(
    typeof position === 'object' ? position : undefined,
    (point, edge) => place(edge ?? point),
    68,
    68,
  );
  const pinned = tabs.some((t) => t.id === active);
  return (
    <div
      ref={panel}
      data-count={total}
      data-order={order}
      data-folded={folded}
      onMouseEnter={enter}
      onMouseLeave={leave}
      onFocus={enter}
      onBlur={leave}
      className="rf-floating rf-paper"
      data-place={style ? 'free' : position}
      style={style}
    >
      <div className="rf-gripbar">
        {!phone && (
          <span
            aria-hidden
            className="rf-grip"
            title="Drag controls"
            {...handle}
          >
            <DotsSix size={22} />
          </span>
        )}
        {scope}
        {phone && !personal && (
          <>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Previous block"
              onClick={() => move(-1)}
            >
              <CaretLeft />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Next block"
              onClick={() => move(1)}
            >
              <CaretRight />
            </Button>
          </>
        )}
        {(phone && tabs.length > 0) ||
        (tabs.length >= 2 && !grouped && pinned) ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="mr-auto px-1"
                aria-label="Pins"
              >
                Pins
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {tabs.map((t) => (
                <DropdownMenuItem key={t.id} onSelect={() => select(t.id)}>
                  {t.title}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            variant="ghost"
            className="mr-auto min-w-0 px-2"
            title={'Locate ' + label}
            aria-label={personal ? 'Edit my controls' : 'Locate ' + label}
            onClick={locate}
          >
            <Crosshair />
            <span className="truncate">{label}</span>
          </Button>
        )}
        {actions}
        {!phone && tabs.length > 1 && (
          <Button
            size="icon"
            variant="ghost"
            aria-label="Group pinned controls"
            title="Group pinned controls"
            aria-pressed={grouped}
            onClick={toggleGroup}
          >
            <SlidersHorizontal />
          </Button>
        )}
        {!grouped && (
          <Button
            size="icon"
            variant="ghost"
            aria-pressed={pinned}
            aria-label={pinned ? 'Unpin block' : 'Pin block'}
            title={pinned ? 'Unpin block' : 'Pin block'}
            onClick={togglePin}
          >
            <PushPin weight={pinned ? 'fill' : 'regular'} />
          </Button>
        )}
        {!phone && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Arrange controls"
                title="Arrange controls"
              >
                <DotsThree weight="bold" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {!phone && (
                <>
                  <DropdownMenuItem onSelect={() => place('left')}>
                    Move left
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => place('right')}>
                    Move right
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => place('below')}>
                    Move below
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem onSelect={reset}>Reset layout</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          size="icon"
          variant="ghost"
          aria-label={folded ? 'Expand controls' : 'Hide controls'}
          title="Hide controls"
          onClick={hide}
        >
          {folded ? <CaretUp /> : <CaretDown />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={'Close ' + label}
          title="Close"
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {!folded && children}
    </div>
  );
}
