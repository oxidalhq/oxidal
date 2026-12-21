// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { X } from '@phosphor-icons/react';
import { type RefObject, useState } from 'react';

import { Button } from '../components/ui/button';
import { MODELS } from '../patterns/swap.fixtures';
import { CaptureChoice } from './capture-choice';
import { GearIdentity } from './gear-identity';
import { type Block, type Gear, previewTones } from './rig-model';
import { TonePreview } from './tone-source';
export function SwapGear({
  chooser,
  onSwap,
  block,
  update,
  downloads,
  download,
}: {
  downloads: string[];
  download: (ids: string[]) => void;
  onSwap: () => void;
  chooser: RefObject<HTMLDialogElement | null>;
  block: Block;
  update: (next: Partial<Block>) => void;
}) {
  const [visit, nextVisit] = useState(0);
  const [search, query] = useState('');
  const selectedSlot = block.slot;
  const tone =
    selectedSlot.type === 'NAM' || selectedSlot.type === 'IR'
      ? previewTones[selectedSlot.type]
      : undefined;
  const captures = MODELS.filter(
    (m) =>
      m.origin?.kind === 'tone3000' &&
      (selectedSlot.type === 'IR' ? m.kind === 'cab' : m.kind !== 'cab') &&
      [m.label, m.creator, m.caption]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  function choose(gear: Gear) {
    if (
      gear.pluginUri
        ? gear.pluginUri !== block.gear.pluginUri
        : gear.name !== block.gear.name || gear.model !== block.gear.model
    )
      update({
        gear,
        namSize: gear.tone === previewTones.NAM ? 1 : undefined,
        values:
          gear.initial ??
          (selectedSlot.initial.length === block.values.length
            ? block.values
            : selectedSlot.initial),
      });
    chooser.current?.close();
    onSwap();
  }
  return (
    <dialog
      onClose={() => {
        query('');
        nextVisit((n) => n + 1);
      }}
      ref={chooser}
      aria-label="Swap gear"
    >
      <div className="rf-title">
        <b>Swap {selectedSlot.type}</b>
        <Button
          variant="outline"
          aria-label="Close"
          onClick={() => chooser.current?.close()}
        >
          <X size={20} />
        </Button>
      </div>
      {!tone && selectedSlot.choices.length > 8 && (
        <input
          type="search"
          aria-label="Find a plugin"
          placeholder="Find a plugin or maker"
          value={search}
          onChange={(e) => query(e.target.value)}
        />
      )}
      {selectedSlot.choices
        .filter(
          (g) =>
            !!tone ||
            [g.name, g.maker]
              .join(' ')
              .toLowerCase()
              .includes(search.toLowerCase()),
        )
        .map((gear: Gear) => (
          <Button
            variant="outline"
            key={gear.pluginUri ?? gear.name}
            aria-pressed={
              gear.pluginUri
                ? gear.pluginUri === block.gear.pluginUri
                : gear.name === block.gear.name
            }
            onClick={() => choose(gear)}
          >
            <GearIdentity gear={gear} />
          </Button>
        ))}
      {tone && (
        <TonePreview
          key={block.id + visit}
          tone={tone}
          load={(model) => choose({ tone, name: tone.title, model })}
        >
          <input
            type="search"
            className="min-h-touch w-full rounded-lg border px-3"
            placeholder="Find a capture or creator"
            aria-label="Find a capture or creator"
            value={search}
            onChange={(e) => query(e.target.value)}
          />
          {!captures.length && <p>No matching captures</p>}
          {captures.map((m) => {
            const origin = m.origin;
            return (
              origin?.kind === 'tone3000' && (
                <CaptureChoice
                  key={m.id}
                  model={m}
                  action="Use"
                  installed={downloads.includes(m.id)}
                  download={() => download([...downloads, m.id])}
                  add={(model) =>
                    choose({ tone: origin, name: m.label, model })
                  }
                />
              )
            );
          })}
        </TonePreview>
      )}
    </dialog>
  );
}
