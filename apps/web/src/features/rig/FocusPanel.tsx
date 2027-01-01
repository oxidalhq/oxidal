// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowsInLineHorizontal,
  CaretDown,
  Crosshair,
  DotsSix,
  PushPin,
  X,
} from '@phosphor-icons/react';
import {
  type CSSProperties,
  type ReactNode,
  useLayoutEffect,
  useRef,
} from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { Skeleton } from '@oxidal/design-system/components/states';
import { usePanelDrag } from '@oxidal/design-system/lib/use-panel-drag';

import type { Placement } from './useFocusView';

type Props = {
  label: string;
  phone: boolean;
  active?: boolean;
  open: boolean;
  pinned: boolean;
  locked: boolean;
  placement: Placement;
  place: (p: Placement) => void;
  index: number;
  count: number;
  onPin?: () => void;
  /** The next preset is on its way: hold the panel's place with a skeleton. */
  loading?: boolean;
  /** What pinning does here, when it is more than keeping the panel open. */
  pinHint?: string;
  onClose: () => void;
  onFold: () => void;
  onLocate?: () => void;
  children: ReactNode;
  tabs?: ReactNode;
  actions?: ReactNode;
};

export function FocusPanel({
  label,
  phone,
  active,
  open,
  pinned,
  locked,
  placement,
  place,
  index,
  count,
  onPin,
  loading = false,
  pinHint,
  onClose,
  onFold,
  onLocate,
  children,
  tabs,
  actions,
}: Props) {
  const position = phone ? 'bottom' : placement;
  const { panel, style, handle } = usePanelDrag(
    typeof position === 'object' ? position : undefined,
    (point) => place(point),
    60,
    64,
  );
  // A loading preset has no controls to show yet: hold the height they had.
  const content = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  useLayoutEffect(() => {
    const el = content.current;
    if (!el) return;
    el.style.minHeight = loading && height.current ? height.current + 'px' : '';
    if (loading || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => {
      height.current = el.offsetHeight;
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [loading]);
  return (
    <div
      className="focus-inspector"
      ref={panel}
      tabIndex={-1}
      hidden={!open}
      role="region"
      aria-label={pinned ? 'Pinned ' + label : label + ' editor'}
      data-place={style ? 'free' : position}
      data-multiple={count > 1}
      style={
        {
          ...style,
          '--order': index,
          '--count': Math.max(1, count),
        } as CSSProperties
      }
    >
      <div className="focus-grip">
        {!phone && (
          <span
            aria-hidden="true"
            title="Drag controls"
            className="grid size-11 shrink-0 cursor-grab touch-none place-items-center active:cursor-grabbing"
            {...handle}
          >
            <DotsSix size={21} />
          </span>
        )}

        <b className="min-w-0 flex-1 truncate text-sm" title={label}>
          {label}
        </b>
        {actions}
        {onPin && (
          <Button
            variant="ghost"
            size="icon"
            aria-pressed={pinned}
            title={(!pinned && pinHint) || (pinned ? 'Unpin ' : 'Pin ') + label}
            aria-label={(pinned ? 'Unpin ' : 'Pin ') + label}
            disabled={locked}
            onClick={onPin}
          >
            <PushPin weight={pinned ? 'fill' : 'regular'} />
          </Button>
        )}
        {!phone && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={
              (position === 'right'
                ? 'Dock controls below'
                : 'Dock controls right') + (active ? '' : ' for ' + label)
            }
            onClick={() => place(position === 'right' ? 'bottom' : 'right')}
          >
            <ArrowsInLineHorizontal />
          </Button>
        )}
        {onLocate && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={active ? 'Find selected block' : 'Find ' + label}
            disabled={locked}
            onClick={onLocate}
          >
            <Crosshair />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label={active ? 'Fold controls' : 'Fold ' + label}
          onClick={onFold}
        >
          <CaretDown />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={active ? 'Close controls' : 'Close ' + label}
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {tabs}
      <div
        ref={content}
        className="focus-content"
        data-loading={loading || undefined}
      >
        <div className="focus-held" inert={loading}>
          {children}
        </div>
        {loading && <PanelSkeleton />}
      </div>
    </div>
  );
}

/** Tiles over a row of cards: the shape Scenes and a block's controls share. */
function PanelSkeleton() {
  return (
    <div
      data-slot="panel-skeleton"
      className="focus-skeleton"
      aria-hidden="true"
    >
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-11" />
      ))}
      {[0, 1].map((i) => (
        <Skeleton key={i} className="col-span-2 h-16" />
      ))}
    </div>
  );
}
