import './compact-rig.css';
import { rigLevel } from './rig-figures';

function peak(channels?: (number | null)[] | null) {
  const values = channels?.filter(
    (n): n is number => n != null && Number.isFinite(n),
  );
  return values?.length ? rigLevel(Math.max(...values)) : '—';
}

/** @see docs/interface.md */
export function CompactRig({
  className,
  input,
  output,
  cpu,
  dsp,
  muted,
  guitar,
  processing,
  levels,
}: {
  className: string;
  input?: (number | null)[] | null;
  output?: (number | null)[] | null;
  cpu?: number | null;
  dsp?: number | null;
  muted?: boolean;
  guitar: () => void;
  processing: () => void;
  levels: () => void;
}) {
  return (
    <div
      className={'compact-rig ' + className}
      role="group"
      aria-label="Signal and processing"
    >
      <button
        type="button"
        aria-label="Input levels and guitar"
        onClick={guitar}
      >
        IN {peak(input)}
      </button>
      <button type="button" onClick={processing}>
        <span>CPU {cpu == null ? '—' : Math.round(cpu) + '%'}</span>
        <span>DSP {dsp == null ? '—' : Math.round(dsp) + '%'}</span>
      </button>
      <button type="button" aria-label="Output and guitar" onClick={levels}>
        OUT {muted ? 'Muted' : peak(output)}
      </button>
    </div>
  );
}
