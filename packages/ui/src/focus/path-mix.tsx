// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import {
  branchName,
  nameBranch,
  setBranchLevel,
  type Split,
} from '../lib/route';
import type { BlockModel } from '../widgets/block-editor';
import { SILENT } from '../widgets/scene-editor';
import type { Sound } from './session-model';

export type PathBalance = { pan: number; invert: boolean };
export function PathMix({
  owner,
  index,
  sound,
  commit,
}: {
  owner: Split<BlockModel>;
  index: number;
  sound: Sound;
  commit: (p: Partial<Sound>) => void;
}) {
  const [name, rename] = useState(owner.names?.[index] ?? '');
  const [gain, setGain] = useState(() =>
    Math.round(
      (owner.levels?.[index] ?? 0) <= SILENT
        ? 0
        : 100 * 10 ** ((owner.levels?.[index] ?? 0) / 20),
    ),
  );
  const [balance, setBalance] = useState(
    sound.balance?.[owner.id]?.[index] ?? { pan: 0, invert: false },
  );
  const { pan, invert } = balance;
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">
        Path mix · {branchName(owner, index)}
      </summary>
      <div className="mt-3 grid gap-3">
        <input
          className="min-h-touch w-full rounded-lg border px-3"
          aria-label="Path name"
          value={name}
          placeholder="Path name"
          onChange={(e) => rename(e.target.value)}
        />
        <Slider
          label="Level"
          min={0}
          max={400}
          step={5}
          readout={gain + '%'}
          value={[gain]}
          onValueChange={(v) => setGain(v[0] ?? 0)}
        />
        <Slider
          label="Pan"
          min={-100}
          max={100}
          step={5}
          readout={
            pan === 0
              ? 'Centre'
              : Math.abs(pan) + '% ' + (pan < 0 ? 'left' : 'right')
          }
          value={[pan]}
          onValueChange={(v) => setBalance({ ...balance, pan: v[0] ?? 0 })}
        />
        <Button
          variant={invert ? 'default' : 'outline'}
          aria-pressed={invert}
          onClick={() => setBalance({ ...balance, invert: !invert })}
        >
          Invert polarity
        </Button>
        <Button
          onClick={() => {
            const named = nameBranch(sound.route, owner.id, index, name.trim());
            const levels = setBranchLevel(
              named,
              owner.id,
              index,
              gain === 0 ? SILENT : 20 * Math.log10(gain / 100),
            );
            const sides = owner.branches.map((_, i) =>
              i === index
                ? balance
                : (sound.balance?.[owner.id]?.[i] ?? { pan: 0, invert: false }),
            );
            commit({
              route: levels,
              balance: { ...sound.balance, [owner.id]: sides },
            });
          }}
        >
          Apply to preset
        </Button>
      </div>
    </details>
  );
}
