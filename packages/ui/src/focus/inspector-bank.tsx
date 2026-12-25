// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowsLeftRight, Trash } from '@phosphor-icons/react';
import { type ReactNode, useState } from 'react';

import { Button } from '../components/ui/button';
import { blocksOf, insertStep, locate, type Step } from '../lib/route';
import { useMedia } from '../lib/use-media';
import { BlockActions } from '../patterns/block-actions';
import type { BlockModel } from '../widgets/block-editor';
import { FloatingPanel, type Placement } from './floating-panel';
import { Favorites } from './player-tools';
import { Inspector, Parameters } from './rig-controls';
import { nameOf } from './rig-model';
import { Scope } from './scene-review';
import type { FavoritesState } from './use-favorites';
import type { Session } from './use-rig-history';
import type { Tool } from './workspace-tools';

export function InspectorBank({
  session: s,
  actions,
  favorites,
  expanded,
  selected,
  pinned,
  setPinned,
  phone,
  select,
  open,
  setOpen,
  inspect,
  locateBlock,
  launch,
  swap,
  remove,
  locked,
  reset,
  add,
}: {
  session: Session;
  actions: ReactNode;
  favorites: FavoritesState;
  expanded?: string;
  selected: string | null;
  pinned: string[];
  setPinned: (ids: string[]) => void;
  phone: boolean;
  select: (id: string | null) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  inspect: (id: string | null) => void;
  locateBlock: (id: string) => void;
  launch: (tool: Tool, id: string) => void;
  swap: (id: string) => void;
  remove: (id: string) => void;
  locked: boolean;
  reset: () => void;
  add: (id: string) => void;
}) {
  const [positions, place] = useState<Record<string, Placement>>({});
  const [folded, fold] = useState<string[]>([]);
  const [grouped, group] = useState(false);
  const [choices, choose] = useState<Record<string, number>>({});
  const pins = pinned.flatMap((id) => s.rig.filter((b) => b.id === id));
  const current = s.rig.find((b) => b.id === selected);
  const together = grouped && pins.length > 1;
  const personal = favorites.visible && favorites.pins.length > 0;
  const following =
    current &&
    open &&
    !personal &&
    current.id !== expanded &&
    !pinned.includes(current.id)
      ? [current]
      : [];
  const compact = useMedia('(max-width:1099px)');
  const capacity = (compact ? 2 : 3) - following.length;
  const visiblePins = pins.slice(-capacity);
  if (current && pinned.includes(current.id) && !visiblePins.includes(current))
    visiblePins[0] = current;
  const panels = personal
    ? []
    : phone
      ? current && open && current.id !== expanded
        ? [current]
        : []
      : [...(together ? pins.slice(0, 1) : visiblePins), ...following];
  // A grouped panel can represent the selection through a different tab.
  const owner = panels.find((b) => b.id === selected) ?? panels[0];
  const tabs = pins.map((b) => ({ id: b.id, title: nameOf(b) }));
  function endPin(id: string) {
    setPinned(pinned.filter((k) => k !== id));
    group(false);
  }
  return (
    <>
      {personal && (
        <FloatingPanel
          key="personal"
          personal
          label="My controls"
          active=""
          tabs={[]}
          grouped
          phone={phone}
          order={0}
          total={1}
          scope={!locked && <Scope session={s} />}
          actions={actions}
          folded={folded.includes('personal')}
          hide={() =>
            fold(
              folded.includes('personal')
                ? folded.filter((k) => k !== 'personal')
                : [...folded, 'personal'],
            )
          }
          placement={positions.personal ?? 'below'}
          place={(p) => place({ ...positions, personal: p })}
          reset={() => place({ ...positions, personal: 'below' })}
          enter={() => inspect(null)}
          leave={() => inspect(null)}
          locate={() => launch('My controls', selected ?? '')}
          close={() => favorites.show(false)}
          select={select}
          move={() => {}}
          togglePin={() => {}}
          toggleGroup={() => {}}
        >
          <section className="rf-panel pb-3!" aria-label="My controls">
            <Favorites s={s} {...favorites} locked={locked} />
          </section>
        </FloatingPanel>
      )}
      {panels.map((b, i) => {
        const id = b.id;
        const pinnedHere = pinned.includes(id);
        const slot = pinnedHere ? id : 'follow';
        const combined = together && pinnedHere;
        const model = s.blocks.find((m) => m.id === id)!;
        const index = s.rig.indexOf(b);
        const collapsed = folded.includes(id) && pinnedHere && !phone;
        function setRoute(route: Step<BlockModel>[]) {
          s.edit({ route });
        }
        function duplicate() {
          const where = locate(s.sound.route, id);
          if (!where) return;
          const copy = {
            ...model,
            id: crypto.randomUUID(),
            label: model.label + ' copy',
          };
          const route = insertStep(
            s.sound.route,
            where.path,
            where.index + 1,
            copy,
          );
          s.edit({
            route,
            scenes: s.sound.scenes.map((m) => ({
              ...m,
              on: { ...m.on, [copy.id]: m.id === s.scene?.id && model.on },
            })),
          });
          select(copy.id);
        }
        return (
          <FloatingPanel
            key={slot}
            scope={!locked && <Scope session={s} />}
            actions={owner === b ? actions : null}
            phone={phone}
            order={i}
            total={panels.length}
            folded={collapsed || (expanded === id && !combined)}
            enter={() => inspect(id)}
            leave={() => inspect(null)}
            locate={() => locateBlock(id)}
            label={
              combined
                ? 'Pinned controls'
                : pinnedHere
                  ? pinned.indexOf(id) + 1 + ' · ' + nameOf(b)
                  : nameOf(b)
            }
            placement={positions[slot] ?? 'below'}
            place={(p) => place({ ...positions, [slot]: p })}
            tabs={tabs}
            active={id}
            grouped={combined}
            toggleGroup={() => {
              group(!together);
              fold([]);
              if (phone && pins[0]) select(pins[0].id);
            }}
            select={select}
            move={(d) => {
              const next = s.rig[index + d];
              if (next) select(next.id);
            }}
            togglePin={() => {
              if (pinnedHere) {
                endPin(id);
                select(id);
              } else {
                place({
                  ...positions,
                  [id]: positions.follow ?? 'below',
                  follow: 'below',
                });
                setPinned([...pinned, id]);
                group(false);
              }
            }}
            hide={() => {
              if (!pinnedHere || phone) setOpen(false);
              else
                fold(
                  collapsed ? folded.filter((k) => k !== id) : [...folded, id],
                );
            }}
            close={() => {
              if (combined) {
                group(false);
                return;
              }
              if (pinnedHere) endPin(id);
              if (selected === id) select(null);
            }}
            reset={() => {
              place({});
              fold([]);
              reset();
            }}
          >
            {combined ? (
              <section className="rf-panel" aria-label="Grouped controls">
                <div className="rf-tracks">
                  {pins.map((pin) => (
                    <div key={pin.id}>
                      <select
                        aria-label={'Parameter for ' + nameOf(pin)}
                        value={choices[pin.id] ?? pin.values.length - 1}
                        onChange={(e) =>
                          choose({
                            ...choices,
                            [pin.id]: Number(e.target.value),
                          })
                        }
                      >
                        {pin.ports?.map((p, n) => (
                          <option key={p.id} value={n}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                      <Parameters
                        {...s.controls(pin)}
                        compact
                        index={choices[pin.id]}
                      />
                    </div>
                  ))}
                </div>
              </section>
            ) : (
              <>
                <Inspector
                  band={(index, value) => s.band(id, index, value)}
                  model={model}
                  original={
                    blocksOf(s.saved.route).find((k) => k.id === id)?.controls
                  }
                  adjust={(values) => s.change(id, values)}
                  editorLabel={
                    panels.length > 1
                      ? 'Block editor · ' + (i + 1) + ' · ' + nameOf(b)
                      : undefined
                  }
                  {...s.controls(b)}
                  details={() => launch('Tone details', id)}
                />
                <div className="rf-actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => launch('All controls', id)}
                  >
                    All controls
                    <span className="rf-wide"> · {model.controls.length}</span>
                  </Button>
                  {!locked && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => launch('Routing', id)}
                      >
                        Routing
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={'Add after ' + nameOf(b)}
                        onClick={() => add(id)}
                      >
                        + Add<span className="rf-wide"> after</span>
                      </Button>
                      {b.slot.choices.length > 1 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          title={'Swap ' + b.slot.type}
                          aria-label={'Swap ' + b.slot.type}
                          onClick={() => swap(id)}
                        >
                          <ArrowsLeftRight />
                          <span className="rf-action-label">
                            Swap {b.slot.type}
                          </span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="rf-delete"
                        title={'Delete ' + nameOf(b)}
                        aria-label={'Delete ' + nameOf(b)}
                        onClick={() => remove(id)}
                      >
                        <Trash />
                        <span>Delete</span>
                      </Button>
                      <BlockActions
                        block={model}
                        route={s.sound.route}
                        onRoute={setRoute}
                        onDuplicate={duplicate}
                        onRemove={() => remove(id)}
                      />
                    </>
                  )}
                </div>
              </>
            )}
          </FloatingPanel>
        );
      })}
    </>
  );
}
