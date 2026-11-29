import { type PointerEvent, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { cn } from '../lib/cn';
import { formatDb, formatHz } from '../lib/venue-eq';
import { blockPanelVisualClass } from './selected-block-panel';

export type NativeBand = {
  type: string;
  freqHz: number;
  gainDb: number;
  q: number;
};
type Point = { x: number; y: number };
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const distance = (a: Point, b: Point) =>
  Math.max(12, Math.hypot(a.x - b.x, a.y - b.y));

/** Drag a native band in frequency and gain, or spread two fingers to widen its bandwidth.
 * @see docs/native-tone3000.md
 */
export function NativeBandGraph<T extends NativeBand>({
  bands,
  enabled,
  compact,
  disabled,
  onOpen,
  onBand,
  onDrag,
}: {
  bands: readonly T[];
  enabled: boolean;
  compact?: boolean;
  disabled?: boolean;
  onOpen?: () => void;
  /** Pins a live drag to its original engine revision. Cancel restores the opening band. */
  onDrag?: (index: number, original: T) => (band: T, finished: boolean) => void;
  onBand: (index: number, band: T) => void;
}) {
  const gesture = useRef<{
    index: number;
    original: T;
    band: T;
    origin: Point;
    points: Map<number, Point>;
    update?: (band: T, finished: boolean) => void;
    separation?: number;
    startQ?: number;
  } | null>(null);
  const [draft, setDraft] = useState<{ index: number; band: T } | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const finish = (event: PointerEvent, cancelled: boolean) => {
    const g = gesture.current;
    if (!g || !g.points.delete(event.pointerId)) return;
    if (!cancelled && g.points.size) return;
    gesture.current = null;
    setDraft(null);
    if (g.update) {
      g.update(cancelled ? g.original : g.band, true);
      return;
    }
    if (
      !cancelled &&
      !disabled &&
      g.band !== g.original &&
      bands[g.index]?.freqHz === g.original.freqHz &&
      bands[g.index]?.gainDb === g.original.gainDb &&
      bands[g.index]?.q === g.original.q &&
      bands[g.index]?.type === g.original.type
    )
      onBand(g.index, g.band);
  };
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if ((disabled && !gesture.current) || event.button !== 0) return;
    const point = { x: event.clientX, y: event.clientY };
    let g = gesture.current;
    if (!g) {
      const handle = (event.target as Element).closest<HTMLElement>(
        '[data-band-index]',
      );
      if (!handle) return;
      const index = Number(handle.dataset.bandIndex),
        original = bands[index];
      if (!original) return;
      g = { index, original, band: original, origin: point, points: new Map() };
      g.update = onDrag?.(index, original);
      gesture.current = g;
    }
    if (
      g.points.size >= 2 ||
      (g.separation !== undefined && g.points.size === 1)
    )
      return;
    g.points.set(event.pointerId, point);
    if (g.points.size === 2) {
      const [a, b] = Array.from(g.points.values());
      g.separation = distance(a!, b!);
      g.startQ = g.band.q;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const freqLimits = (index: number): [number, number] => [
    index ? bands[index - 1]!.freqHz * 1.02 : 20,
    index + 1 < bands.length ? bands[index + 1]!.freqHz * 0.98 : 20000,
  ];
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current,
      bounds = plot.current?.getBoundingClientRect();
    if (!g?.points.has(event.pointerId) || !bounds?.width || !bounds.height)
      return;
    const point = { x: event.clientX, y: event.clientY };
    g.points.set(event.pointerId, point);
    if (g.separation !== undefined) {
      if (g.points.size !== 2) return;
      const [a, b] = Array.from(g.points.values());
      g.band = {
        ...g.band,
        q: clamp((g.startQ! * g.separation) / distance(a!, b!), 0.1, 10),
      };
    } else {
      const fine = event.shiftKey ? 0.125 : 1;
      const dx = (point.x - g.origin.x) * fine,
        dy = (point.y - g.origin.y) * fine;
      g.origin = point;
      g.band = {
        ...g.band,
        freqHz: clamp(
          g.band.freqHz * 10 ** ((3 * dx) / bounds.width),
          ...freqLimits(g.index),
        ),
        ...(g.band.type.endsWith('cut')
          ? { q: clamp(g.band.q * Math.exp(-dy * 0.02), 0.1, 10) }
          : {
              gainDb: clamp(g.band.gainDb - (30 * dy) / bounds.height, -15, 15),
            }),
      };
    }
    g.update?.(g.band, false);
    setDraft({ index: g.index, band: g.band });
  };
  return (
    <div
      className={cn('flex flex-col', blockPanelVisualClass, compact && 'h-20')}
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span>EQ band gains{enabled ? '' : ' · bypassed'}</span>
        {onOpen && (
          <Button
            variant="ghost"
            size="xs"
            onClick={onOpen}
            aria-label="EQ band gains · Edit bands"
          >
            Edit bands
          </Button>
        )}
      </div>
      <div
        ref={plot}
        className="relative mx-3 my-2 min-h-8 flex-1 touch-none border-y border-border"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
        onLostPointerCapture={(e) => finish(e, true)}
      >
        {bands.map((stored, index) => {
          const band = draft?.index === index ? draft.band : stored;
          const text = `${formatHz(band.freqHz)} · ${formatDb(band.gainDb)} · Q ${band.q.toFixed(2)}`;
          return (
            <button
              type="button"
              key={index}
              data-band-index={index}
              disabled={disabled}
              aria-label={`EQ band ${index + 1}, ${text}`}
              title={text}
              className="absolute grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full"
              style={{
                left:
                  clamp((Math.log10(band.freqHz / 20) / 3) * 100, 0, 100) + '%',
                top: 50 - (band.gainDb / 30) * 100 + '%',
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpen?.();
                  return;
                }
                if (
                  !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(
                    e.key,
                  )
                )
                  return;
                e.preventDefault();
                const direction =
                  e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1;
                if (e.shiftKey)
                  onBand(index, {
                    ...band,
                    q: clamp(band.q * 1.1 ** direction, 0.1, 10),
                  });
                else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
                  onBand(index, {
                    ...band,
                    freqHz: clamp(
                      band.freqHz * 2 ** (direction / 12),
                      ...freqLimits(index),
                    ),
                  });
                else if (!band.type.endsWith('cut'))
                  onBand(index, {
                    ...band,
                    gainDb: clamp(band.gainDb + direction * 0.5, -15, 15),
                  });
              }}
            >
              <span className="grid size-4 place-items-center rounded-full border border-foreground bg-background font-mono text-[10px]">
                {index + 1}
              </span>
            </button>
          );
        })}
      </div>
      {draft && (
        <span className="text-xs">
          {formatHz(draft.band.freqHz)} · {formatDb(draft.band.gainDb)} · Q{' '}
          {draft.band.q.toFixed(2)}
        </span>
      )}
    </div>
  );
}
