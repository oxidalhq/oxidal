// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useContext, useEffect, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import {
  branchName,
  nameBranch,
  setBranchLevel,
  type Split,
} from '../lib/route';
import type { BlockModel } from '../widgets/block-editor';
import { PathRow } from '../widgets/path-row';
import { type PathTool, PathTools } from '../widgets/path-tools';
import { SILENT } from '../widgets/scene-editor';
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
  { sound, owner, index }: Pick<PathMixProps, 'sound' | 'owner' | 'index'>,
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
  const label = branchName(owner, index);
  return (
    <div role="group" aria-label={'Path mix · ' + label} className="grid gap-1">
      <div className="mb-1 flex items-center gap-1">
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
      {owner.branches.map((_, i) => {
        const level = Math.max(SILENT, owner.levels?.[i] ?? 0);
        const balance = sound.balance?.[owner.id]?.[i] ?? {
          pan: 0,
          invert: false,
        };
        return (
          <PathRow
            key={i}
            path={i + 1}
            name={owner.names?.[i]}
            selected={i === index}
            value={{ level, pan: balance.pan / 100, invert: balance.invert }}
            onCommit={(next) =>
              edit(
                next.level === level
                  ? {
                      balance: withBalance(
                        { sound, owner, index: i },
                        {
                          pan: Math.round(next.pan * 100),
                          invert: next.invert,
                        },
                      ),
                    }
                  : {
                      route: setBranchLevel(
                        sound.route,
                        owner.id,
                        i,
                        next.level,
                      ),
                    },
              )
            }
          />
        );
      })}
      {owner.branches.length > 1 && <SamplePathTools {...props} />}
    </div>
  );
}

/** Stands in for the device, which listens to the paths: in this sample the
 * second path is always upside down and 3 dB too loud. */
function SamplePathTools({ owner, sound, edit }: PathMixProps) {
  const [working, setWorking] = useState<PathTool | null>(null);
  const [note, setNote] = useState('');
  const [before, setBefore] = useState<Partial<Sound> | null>(null);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = (tool: PathTool) => {
    setWorking(tool);
    timer.current = window.setTimeout(() => {
      setWorking(null);
      setBefore({ route: sound.route, balance: sound.balance });
      const second = sound.balance?.[owner.id]?.[1] ?? {
        pan: 0,
        invert: false,
      };
      if (tool === 'align') {
        setNote(
          second.invert
            ? 'These paths already line up.'
            : 'Flipped path 2. The paths line up now.',
        );
        if (second.invert) setBefore(null);
        else
          edit({
            balance: withBalance(
              { sound, owner, index: 1 },
              { ...second, invert: true },
            ),
          });
        return;
      }
      const level = owner.levels?.[1] ?? 0;
      setNote('Turned path 2 down 3.0 dB. The paths are equally loud.');
      edit({ route: setBranchLevel(sound.route, owner.id, 1, level - 3) });
    }, 900);
  };
  return (
    <PathTools
      working={working}
      note={note}
      onRun={run}
      onUndo={
        before
          ? () => {
              edit(before);
              setBefore(null);
              setNote('');
            }
          : undefined
      }
    />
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
