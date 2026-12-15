import type { ReactNode } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import type { ChainCanvasControl } from '@oxidal/design-system/lib/chain-canvas-control';
import { FocusZoom } from '@oxidal/design-system/widgets/focus-zoom';

import { useResource } from '../../resourceContext';

export function PhoneMeters({
  show,
}: {
  show: (side: 'input' | 'output') => void;
}) {
  const data = useResource();
  function peak(channels?: (number | null)[] | null) {
    const values = channels?.filter(
      (n): n is number => n != null && Number.isFinite(n),
    );
    return values?.length ? Math.max(...values).toFixed(1) + ' dBFS' : '—';
  }
  const cpu = data?.readings.cpu;
  const dsp = data?.readings.dsp;
  return (
    <div
      className="focus-peaks"
      role="group"
      aria-label="Signal and processing"
    >
      <button
        type="button"
        aria-label="Input levels and guitar"
        onClick={() => show('input')}
      >
        IN {peak(data?.levels?.input)}
      </button>
      <span>CPU {cpu == null ? '—' : Math.round(cpu) + '%'}</span>
      <span>DSP {dsp == null ? '—' : Math.round(dsp.p95 * 100) + '%'}</span>
      <button
        type="button"
        aria-label="Output and guitar"
        onClick={() => show('output')}
      >
        OUT {peak(data?.levels?.output)}
      </button>
    </div>
  );
}

export function FocusCanvasTools({
  phone,
  map,
  tidy,
  canvas,
  onChainView,
  options,
}: {
  phone: boolean;
  map: boolean;
  tidy: () => void;
  canvas: ChainCanvasControl;
  onChainView?: (view: 'map' | 'tree') => void;
  options?: ReactNode;
}) {
  return (
    <div className="focus-strip">
      {map && (
        <Button
          variant="ghost"
          onClick={() => {
            tidy();
            requestAnimationFrame(canvas.fit);
          }}
        >
          Tidy
        </Button>
      )}
      <Button
        variant="ghost"
        onClick={() => onChainView?.(map ? 'tree' : 'map')}
      >
        {map ? 'Tree' : 'Map'}
      </Button>
      <FocusZoom canvas={canvas} compact={phone} />
      {options}
    </div>
  );
}
