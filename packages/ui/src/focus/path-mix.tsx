// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useContext, useState } from 'react';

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
import {
  Fader,
  FaderRange,
  FaderThumb,
  FaderTrack,
  FaderValue,
} from './audiocn/fader';
import { PanControl } from './audiocn/pan-control';
import { KnobView } from './knob-view';
import type { Sound } from './session-model';

export type PathBalance = { pan: number; invert: boolean };
type PathMixProps = {
  owner: Split<BlockModel>;
  index: number;
  sound: Sound;
  /** Saves and closes the panel. */
  commit: (p: Partial<Sound>) => void;
  /** Saves and leaves the panel open. */
  edit: (p: Partial<Sound>) => void;
  /** Less common path actions, beside the name. */
  menu?: ReactNode;
};

export function PathMix(props: PathMixProps) {
  return useContext(KnobView) ? (
    <LivePathMix {...props} />
  ) : (
    <PathMixForm {...props} />
  );
}

function withBalance(
  { sound, owner, index }: PathMixProps,
  balance: PathBalance,
) {
  return {
    ...sound.balance,
    [owner.id]: owner.branches.map((_, i) =>
      i === index
        ? balance
        : (sound.balance?.[owner.id]?.[i] ?? { pan: 0, invert: false }),
    ),
  };
}

// Each change goes straight to the preset, one Undo step per gesture.
function LivePathMix(props: PathMixProps) {
  const { owner, index, sound, edit } = props;
  const saved = Math.max(SILENT, owner.levels?.[index] ?? 0);
  const balance = sound.balance?.[owner.id]?.[index] ?? {
    pan: 0,
    invert: false,
  };
  const [level, setLevel] = useState<number | null>(null);
  const [pan, setPan] = useState<number | null>(null);
  const side = pan ?? balance.pan;
  const label = branchName(owner, index);
  return (
    <div role="group" aria-label={'Path mix · ' + label} className="grid gap-3">
      <div className="flex items-center gap-1">
        <input
          key={owner.names?.[index] ?? ''}
          className="min-h-touch min-w-0 flex-1 rounded-lg border border-border bg-background px-3"
          aria-label="Path name"
          defaultValue={owner.names?.[index] ?? ''}
          placeholder={'Path ' + label}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e) => {
            const name = e.currentTarget.value.trim();
            if (name !== (owner.names?.[index] ?? ''))
              edit({ route: nameBranch(sound.route, owner.id, index, name) });
          }}
        />
        {props.menu}
      </div>
      <Fader
        aria-label="Level"
        className="min-h-control flex-row items-center"
        min={SILENT}
        max={12}
        step={0.5}
        taper="audio"
        resetValue={0}
        format={(db) => (db <= SILENT ? 'Off' : db.toFixed(1) + ' dB')}
        value={level ?? saved}
        onValueChange={setLevel}
        onValueCommitted={(db) => {
          setLevel(null);
          if (db !== saved)
            edit({ route: setBranchLevel(sound.route, owner.id, index, db) });
        }}
      >
        <span className="w-12 shrink-0 text-sm font-medium">Level</span>
        <FaderTrack>
          <FaderRange />
          <FaderThumb />
        </FaderTrack>
        <FaderValue
          editable
          className="w-20 shrink-0 text-right whitespace-nowrap"
        />
      </Fader>
      <div className="flex min-h-control items-center gap-2">
        <span className="w-12 shrink-0 text-sm font-medium">Pan</span>
        <PanControl
          aria-label="Pan"
          value={side / 100}
          onValueChange={(v) => setPan(Math.round(v * 100))}
          onValueCommitted={(v) => {
            const next = Math.round(v * 100);
            setPan(null);
            if (next !== balance.pan)
              edit({
                balance: withBalance(props, { ...balance, pan: next }),
              });
          }}
        />
        <span className="w-16 shrink-0 text-right font-mono text-xs tabular-nums">
          {side === 0 ? 'Centre' : (side < 0 ? 'L' : 'R') + Math.abs(side)}
        </span>
        <Button
          size="icon-sm"
          variant={balance.invert ? 'default' : 'outline'}
          className="shrink-0"
          title="Invert polarity"
          aria-label="Invert polarity"
          aria-pressed={balance.invert}
          onClick={() =>
            edit({
              balance: withBalance(props, {
                ...balance,
                invert: !balance.invert,
              }),
            })
          }
        >
          Ø
        </Button>
      </div>
    </div>
  );
}

function PathMixForm(props: PathMixProps) {
  const { owner, index, sound, commit } = props;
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
            commit({ route: levels, balance: withBalance(props, balance) });
          }}
        >
          Apply to preset
        </Button>
      </div>
    </details>
  );
}
