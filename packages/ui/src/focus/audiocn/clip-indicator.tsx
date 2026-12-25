'use client';

// SPDX-FileCopyrightText: 2026 OrcDev
// SPDX-License-Identifier: MIT
// Copied from audiocn 92aabca; only import paths and formatting are changed. See LICENSE.md.
/* eslint-disable */

import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { useImperativeHandle, useRef } from 'react';
import type { Ref } from 'react';

import { useClipHold } from './use-clip-hold';
import { useFrameSource } from './use-frame-source';
import { SILENCE_DB } from './decibels';
import type { FrameSource, MeterFrame } from './types';
import { CLIP_HOLD_MS, CLIP_THRESHOLD_DB } from './zones';
import { cn } from '../../lib/cn';

export interface ClipIndicatorActions {
  /** Feed a level reading. */
  report: (db: number) => void;
  /** Turn the light off and clear the count. */
  reset: () => void;
}

export interface ClipIndicatorProps extends useRender.ComponentProps<'button'> {
  /** Controlled clip state. When set, the component does no detection. */
  clipping?: boolean;
  /** A meter source; the indicator detects clipping itself. */
  source?: FrameSource<MeterFrame> | null;
  /** Levels at or above this count as a clip. Default −1 dBFS. */
  thresholdDb?: number;
  /** How long the light stays on. `Infinity` latches until reset. Default 1500 ms. */
  holdMs?: number;
  onClippingChange?: (clipping: boolean) => void;
  /** Show the number of clips next to the light. Default false. */
  showCount?: boolean;
  /**
   * Stop reading `source` while the indicator is offscreen. Default true. Set
   * false to keep detecting and counting clips while it is out of view.
   */
  pauseWhenHidden?: boolean;
  actionsRef?: Ref<ClipIndicatorActions>;
}

const loudestPeak = (frame: MeterFrame) => {
  let loudest = SILENCE_DB;
  for (const level of frame.channels) {
    loudest = Math.max(loudest, level.peakDb);
  }
  return loudest;
};

export const ClipIndicator = ({
  clipping: clippingProp,
  source,
  thresholdDb = CLIP_THRESHOLD_DB,
  holdMs = CLIP_HOLD_MS,
  onClippingChange,
  showCount = false,
  pauseWhenHidden = true,
  actionsRef,
  render,
  className,
  children,
  ...props
}: ClipIndicatorProps) => {
  const hold = useClipHold({ holdMs, onClippingChange, thresholdDb });
  const clipping = clippingProp ?? hold.clipping;

  const elementRef = useRef<HTMLElement | null>(null);

  useFrameSource(
    source,
    (frame) => {
      hold.report(loudestPeak(frame));
    },
    { pauseWhenHidden, target: elementRef },
  );

  useImperativeHandle(
    actionsRef,
    () => ({ report: hold.report, reset: hold.reset }),
    [hold.report, hold.reset],
  );

  const content = (
    <>
      {children ?? (
        <span
          className="group-data-clipping/clip-indicator:bg-meter-clip size-2 shrink-0 rounded-full bg-muted-foreground/30 transition-colors"
          data-slot="clip-indicator-light"
        />
      )}
      {showCount ? (
        <span className="tabular-nums" data-slot="clip-indicator-count">
          {hold.count}
        </span>
      ) : null}
      <span aria-live="polite" className="sr-only">
        {clipping ? 'Clipping' : ''}
      </span>
    </>
  );

  return useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>(
      {
        'aria-label': clipping
          ? 'Clipping. Reset clip indicator'
          : 'Clip indicator',
        children: content,
        className: cn(
          'group/clip-indicator data-clipping:text-meter-clip-foreground relative inline-flex h-5 shrink-0 items-center justify-center gap-1 rounded-full px-1 text-xs font-medium text-muted-foreground transition-colors outline-none after:absolute after:-inset-1 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30 pointer-coarse:after:-inset-2.5',
          className,
        ),
        onClick: () => {
          hold.reset();
        },
        type: 'button',
      },
      props,
    ),
    ref: elementRef,
    render,
    state: {
      clipping,
      slot: 'clip-indicator',
    },
  });
};
