// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
// @see docs/ai-assistants.md
import { useState } from 'react';

import { FormField, FormGrid } from '../components/ui/form-layout';
import { Caption, Title } from '../components/ui/text';
import type { Take } from './audition';

const dimensions = [
  'Brightness (Hz)',
  'Dynamics (dB)',
  'Gain (dB)',
  'Width (%)',
  'Sustain (dB)',
  'Attack (ms)',
  'Effect and capture count',
] as const;
function numbers(t: Take) {
  const m = t.measurements as Record<string, unknown> | undefined;
  const dry = (m?.di as { signal?: { rms_dbfs?: number } } | undefined)?.signal
    ?.rms_dbfs;
  const wet = m?.rms_dbfs;
  const d = t.details;
  return [
    m?.centre_hz,
    m?.loud_to_soft_db,
    typeof dry === 'number' && typeof wet === 'number' ? wet - dry : null,
    m?.width_percent,
    m?.sustain_db,
    m?.attack_ms,
    d?.effects && d.captures ? d.effects.length + d.captures.length : null,
  ].map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
}

export function ToneExplorer({ takes }: { takes: Take[] }) {
  const [axis, setAxis] = useState(0);
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const rows = takes.map((t) => ({ t, v: numbers(t) }));
  const x = axis,
    y = x === 1 ? 0 : 1;
  const visible = rows.filter(({ v }) => {
    const value = v[x];
    return (
      (!min && !max) ||
      (value != null &&
        (!min || value >= Number(min)) &&
        (!max || value <= Number(max)))
    );
  });
  const position = (value: number, index: number) => {
    const values = rows.flatMap(({ v }) => v[index] ?? []);
    const low = Math.min(...values),
      high = Math.max(...values);
    return low === high ? 0.5 : (value - low) / (high - low);
  };
  return (
    <details className="rounded-xl border border-border p-3">
      <summary className="cursor-pointer font-medium">Tone Explorer</summary>
      <div className="mt-3 grid min-w-0 gap-3">
        <Caption>
          Compare the same passage before preview level matching. Effect and
          capture counts estimate complexity. Device CPU is unmeasured.
        </Caption>
        <FormGrid>
          <FormField>
            Compare by
            <select
              value={axis}
              onChange={(e) => {
                setAxis(Number(e.target.value));
                setMin('');
                setMax('');
              }}
            >
              {dimensions.map((label, i) => (
                <option key={label} value={i}>
                  {label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField>
            Minimum
            <input
              type="number"
              step="any"
              value={min}
              onChange={(e) => setMin(e.target.value)}
            />
          </FormField>
          <FormField>
            Maximum
            <input
              type="number"
              step="any"
              value={max}
              onChange={(e) => setMax(e.target.value)}
            />
          </FormField>
        </FormGrid>
        <Title as="h4" size="sm">
          {dimensions[x]} → · {dimensions[y]} ↑
        </Title>
        <svg
          viewBox="0 0 300 110"
          role="img"
          aria-label="Relative measurements of the filtered takes"
          className="w-full rounded-lg bg-muted"
        >
          <path
            d="M20 10V90H285"
            fill="none"
            stroke="currentColor"
            opacity=".4"
          />
          {visible.map(({ t, v }, i) => {
            const a = v[x],
              b = v[y];
            if (a == null || b == null) return null;
            const point = 45 + 210 * position(a, x),
              height = 76 - 54 * position(b, y);
            return (
              <g key={t.label} fill="currentColor">
                <circle cx={point} cy={height} r="3" />
                <text
                  x={point + (i - 1) * 13}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize="11"
                >
                  {t.label}
                </text>
              </g>
            );
          })}
        </svg>
        <Caption>
          Axes span these takes. Missing measurements stay off the map.
        </Caption>
        <ul aria-label="Filtered sounds" className="grid gap-2">
          {visible.map(({ t, v }) => (
            <li key={t.label} className="text-sm break-words">
              <strong>
                {t.label} · {t.name}
              </strong>
              <Caption>
                {[x, y]
                  .map(
                    (i) =>
                      dimensions[i] + ' ' + (v[i]?.toFixed(1) ?? 'unknown'),
                  )
                  .join(' · ')}
              </Caption>
            </li>
          ))}
        </ul>
        {!visible.length && <Caption>No measured takes in this range.</Caption>}
      </div>
    </details>
  );
}
