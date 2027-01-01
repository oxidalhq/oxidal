// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretRight, Warning } from '@phosphor-icons/react';

import './compact-rig.css';
import { rigLevel } from './rig-figures';

function peak(channels?: (number | null)[] | null) {
  const values = channels?.filter(
    (n): n is number => n != null && Number.isFinite(n),
  );
  return values?.length ? rigLevel(Math.max(...values)) : '—';
}

/** One line under the readings: a hint, or a problem that a tap can fix. */
export type RigNotice = { text: string; onFix?: () => void };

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
  notice,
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
  notice?: RigNotice;
}) {
  return (
    <div
      className={'compact-rig ' + className}
      role="group"
      aria-label="Signal and processing"
    >
      <button type="button" title="Input levels and guitar" onClick={guitar}>
        IN {peak(input)}
      </button>
      <button type="button" onClick={processing}>
        <span>CPU {cpu == null ? '—' : Math.round(cpu) + '%'}</span>
        <span>DSP {dsp == null ? '—' : Math.round(dsp) + '%'}</span>
      </button>
      <button type="button" title="Output and guitar" onClick={levels}>
        OUT {muted ? 'Muted' : peak(output)}
      </button>
      {notice && (
        <div className="compact-rig-notice" role="status">
          {notice.onFix ? (
            <button type="button" onClick={notice.onFix}>
              <Warning weight="fill" aria-hidden="true" />
              {notice.text}
              <CaretRight aria-hidden="true" />
            </button>
          ) : (
            notice.text
          )}
        </div>
      )}
    </div>
  );
}
