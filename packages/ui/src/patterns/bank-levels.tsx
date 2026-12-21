// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Caption, Label } from '../components/ui/text';
import { LoudnessStrip, type MeasuredSound } from './loudness-table';

/** Read-only comparison of saved reference measurements. No playback controls. */
export function BankLevelsPanel({
  sounds,
  missing,
}: {
  sounds: MeasuredSound[];
  missing: string[];
}) {
  const [reference, setReference] = useState('');
  const rows = sounds.map((s) => ({ ...s, level: s.lufs + s.offset_db }));
  const chosen = rows.find((row) => row.key === reference);
  const quietest = rows.reduce<(typeof rows)[number] | undefined>(
    (low, row) => (!low || row.level < low.level ? row : low),
    undefined,
  );
  const target = chosen ?? quietest;
  return (
    <div className="grid min-w-0 gap-2">
      <Caption>
        Saved reference levels after Even out. Manual boosts, live edits and
        peaks during switches are excluded. This preview leaves audio unchanged.
      </Caption>
      {!!missing.length && (
        <Caption role="status" className="[overflow-wrap:anywhere]">
          No current measurement for {missing.slice(0, 3).join(', ')}
          {missing.length > 3 && ` and ${missing.length - 3} more`}. Check the
          starting scene or use Even out bank during rehearsal.
        </Caption>
      )}
      {target && (
        <>
          <Label className="grid min-w-0 gap-1">
            Compare with
            <select
              className="min-h-touch w-full min-w-0 rounded-lg border border-input bg-background px-2"
              value={chosen?.key ?? ''}
              onChange={(event) => setReference(event.target.value)}
            >
              <option value="">Quietest measured sound</option>
              {rows.map((row) => (
                <option key={row.key} value={row.key}>
                  {row.name}
                </option>
              ))}
            </select>
          </Label>
          <LoudnessStrip
            sounds={sounds}
            target={target.level}
            range={rows.reduce(
              (range, row) =>
                Math.max(range, Math.ceil(Math.abs(row.level - target.level))),
              3,
            )}
          />
          <ul
            aria-label="Bank level differences"
            className="m-0 grid max-h-72 min-w-0 list-none divide-y divide-border overflow-y-auto p-0 text-sm"
          >
            {rows.map((row) => {
              const delta = Math.round((row.level - target.level) * 10) / 10;
              return (
                <li
                  key={row.key}
                  className="flex min-w-0 flex-wrap items-baseline justify-between gap-2 py-2"
                >
                  <strong className="[overflow-wrap:anywhere]">
                    {row.name}
                  </strong>
                  <span className="tabular-nums">
                    {row.level.toFixed(1)} LUFS ·{' '}
                    {row === target
                      ? 'Reference'
                      : delta === 0
                        ? 'Same level'
                        : `${Math.abs(delta).toFixed(1)} dB ${delta > 0 ? 'louder' : 'quieter'}`}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
