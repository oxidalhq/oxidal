// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import { getList, insertStep, isSplit, locate } from '../lib/route';
import type { BlockModel } from '../widgets/block-editor';
import { type Block, nameOf } from './rig-model';
import type { Preset } from './session-model';
import type { FavoritesState, Pin } from './use-favorites';
import type { Session } from './use-rig-history';

export function Soundcheck({
  session: s,
  preset,
  reprise,
  cue,
}: {
  reprise: boolean;
  cue: (scene: string) => void;
  session: Session;
  preset: Preset;
}) {
  const show = preset.id === 'show';
  const [expanded, toggle] = useState(false);
  const rows = s.sound.scenes.length
    ? s.sound.scenes.map((scene) => {
        const changed =
          preset.initial.route !== s.sound.route ||
          preset.initial.scenes.find((m) => m.id === scene.id) !== scene;
        const state = changed
          ? 'Needs recheck'
          : show && scene.id === 'initial-5'
            ? 'Needs recheck'
            : show && scene.id === 'initial-9'
              ? 'Unmeasured'
              : show
                ? 'Measured'
                : 'Unknown';
        return {
          id: scene.id,
          name: scene.name,
          state,
          boost: show && scene.id === 'initial-6',
        };
      })
    : [];
  const entry = rows.find(
    (r) => r.id === (reprise ? 'initial-6' : 'initial-1'),
  );
  const pending = rows.filter((r) => r.state !== 'Measured').length;
  return (
    <div className="grid gap-3">
      <small>Even Out · Simulated readings</small>
      <h3 className="text-xl font-semibold">
        {rows.length
          ? pending
            ? pending + ' to check'
            : 'All scenes measured'
          : 'No scene readings'}
      </h3>
      <p className="text-sm">
        Reference target −18 LUFS · Before master and venue EQ
      </p>
      {show && (
        <div className="grid gap-2 rounded-lg border p-3 text-sm">
          <b>{reprise ? '09 · Midnight Run reprise' : '08 · Midnight Run'}</b>
          <span>
            {reprise ? 'Return to 08' : 'Next · 09 reprise'} ·{' '}
            {entry
              ? entry.name + ' · ' + entry.state
              : 'Starting scene missing'}
          </span>
          <Button
            variant="outline"
            disabled={!entry || s.compare}
            onClick={() => entry && cue(entry.id)}
          >
            {reprise ? 'Cue entry 08' : 'Cue entry 09'}
          </Button>
          <small>
            Recalls the starting scene, chart and stem mix. Ends the current
            loop and moves playback to the cue.
          </small>
        </div>
      )}
      <ul className="divide-y">
        {rows.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
          >
            <span className="font-semibold">
              {s.scene?.id === r.id ? '● ' : ''}
              {r.name}
              {r.boost && (
                <span className="ml-2 text-xs">Lead boost +2 dB</span>
              )}
            </span>
            <span
              className={
                r.state === 'Measured'
                  ? 'text-muted-foreground'
                  : 'font-semibold'
              }
            >
              {r.state}
            </span>
          </li>
        ))}
      </ul>
      <Button
        variant="outline"
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        How levels work
      </Button>
      {expanded && (
        <p className="text-sm">
          Live meters show peaks in dBFS. Even Out checks saved tones with a
          fixed phrase. Check changed sounds after saving. Keep deliberate
          boosts separate. Opening this review changes no levels.
        </p>
      )}
    </div>
  );
}

function source(b: Block) {
  return (
    b.gear.pluginUri ??
    JSON.stringify([b.slot.type, b.gear.tone?.page, b.gear.name, b.gear.model])
  );
}
export function Favorites({
  s,
  pins,
  setPins,
  edit = false,
  locked,
}: {
  s: Session;
  pins: Pin[];
  setPins: (pins: Pin[]) => void;
  edit?: boolean;
  locked: boolean;
}) {
  return (
    <div className={edit ? 'grid gap-2' : 'rf-tracks'}>
      {pins.map((pin) => {
        const block = s.rig.find(
          (b) => b.id === pin.block && source(b) === pin.source,
        );
        const port = s.blocks
          .find((b) => b.id === block?.id)
          ?.controls.find((c) => c.id === pin.port);
        const key = pin.block + '-' + pin.port + '-' + pin.source;
        return edit ? (
          <div
            key={key}
            className="flex items-center justify-between gap-2 border-b py-1 text-sm"
          >
            <span>
              {pin.label}
              {!port && ' · Unavailable'}
            </span>
            <Button
              variant="ghost"
              onClick={() => setPins(pins.filter((p) => p !== pin))}
            >
              Remove
            </Button>
          </div>
        ) : (
          <div key={key}>
            {port && block ? (
              <Slider
                label={pin.label}
                readout={
                  Number(port.value.toPrecision(5)) + ' ' + (port.unit ?? '')
                }
                min={port.min}
                max={port.max}
                step={port.step}
                value={[port.value]}
                disabled={locked}
                onPointerDown={s.controls(block).begin}
                onPointerUp={s.controls(block).end}
                onPointerCancel={s.controls(block).cancel}
                onValueChange={([v]) => {
                  if (v !== undefined) s.change(block.id, { [port.id]: v });
                }}
              />
            ) : (
              <p>{pin.label} · Unavailable</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
export function ChooseControls({
  s,
  favorites: f,
  selected,
  locked,
  close,
}: {
  s: Session;
  favorites: FavoritesState;
  selected: string | null;
  locked: boolean;
  close: () => void;
}) {
  const [id, select] = useState(selected ?? s.rig[0]?.id);
  const block = s.rig.find((b) => b.id === id);
  const ports =
    s.blocks
      .find((b) => b.id === id)
      ?.controls.filter((c) => !c.hidden && !c.toggle) ?? [];
  return (
    <div className="grid gap-3">
      <p className="text-sm">
        Choose the controls you reach for while playing. They stay in this order
        across scenes.
      </p>
      <Favorites s={s} {...f} edit locked={locked} />
      <Button
        disabled={!f.pins.length}
        onClick={() => {
          f.show(true);
          close();
        }}
      >
        Show my controls
      </Button>
      <select
        aria-label="Choose a block"
        className="min-h-touch rounded-lg border bg-background px-3"
        value={block?.id ?? ''}
        onChange={(e) => select(e.target.value)}
      >
        {s.rig.map((b) => (
          <option key={b.id} value={b.id}>
            {nameOf(b)}
          </option>
        ))}
      </select>
      {!ports.length && <p>No adjustable ranges here.</p>}
      {block &&
        ports.map((p) => {
          const pinned = f.pins.some(
            (k) =>
              k.block === block.id &&
              k.source === source(block) &&
              k.port === p.id,
          );
          return (
            <Button
              key={p.id}
              variant="outline"
              className="justify-between"
              disabled={pinned}
              onClick={() =>
                f.setPins([
                  ...f.pins,
                  {
                    block: block.id,
                    port: p.id,
                    label: nameOf(block) + ' · ' + p.label,
                    source: source(block),
                  },
                ])
              }
            >
              {p.label}
              <span className="text-xs">{pinned ? 'Pinned' : '+ Pin'}</span>
            </Button>
          );
        })}
    </div>
  );
}

export function CopyBlocks({
  s,
  selected,
  clip,
  copy,
  close,
  locked,
}: {
  s: Session;
  selected: string | null;
  clip: BlockModel[];
  copy: (c: BlockModel[]) => void;
  close: () => void;
  locked: boolean;
}) {
  const [end, setEnd] = useState(0);
  const at = selected ? locate(s.shown, selected) : undefined;
  const list = at ? getList(s.shown, at.path).slice(at.index) : [];
  const group: BlockModel[] = [];
  for (const b of list) {
    if (isSplit(b)) break;
    group.push(b);
  }
  function paste() {
    const path = at?.path ?? [];
    let route = s.sound.route;
    clip.forEach((b, i) => {
      route = insertStep(
        route,
        path,
        (at ? at.index + 1 : route.length) + i * (at ? 1 : 0),
        { ...b, id: crypto.randomUUID(), label: b.label + ' copy' },
      );
    });
    s.edit({ route });
    close();
  }
  return (
    <div className="grid gap-3 text-sm">
      <p>
        Copy the current sound of consecutive blocks on one path. Copies have
        independent controls. Scene assignments and switch bindings stay with
        the originals.
      </p>
      {group.length > 0 && (
        <>
          <strong>Start · {group[0]!.label}</strong>
          <label>
            End with
            <select
              className="mt-1 block min-h-touch w-full rounded-lg border bg-background px-3"
              value={end}
              onChange={(e) => setEnd(Number(e.target.value))}
            >
              {group.map((b, i) => (
                <option key={b.id} value={i}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="outline"
            onClick={() => copy(group.slice(0, end + 1))}
          >
            Copy blocks
          </Button>
        </>
      )}
      {!group.length && <p>Select a block to copy from it.</p>}
      {!!clip.length && (
        <>
          <p className="border-t pt-4">
            {clip.map((b) => b.label).join(' → ')}
          </p>
          <Button disabled={locked} onClick={paste}>
            Paste {group.length ? 'after ' + group[0]!.label : 'at end'} · All
            scenes
          </Button>
        </>
      )}
    </div>
  );
}
