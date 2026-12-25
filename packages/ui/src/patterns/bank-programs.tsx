// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import { Caption, Label } from '../components/ui/text';
import { ControllerSceneMode } from './controller-scene-mode';

type Layout = {
  scenes: number;
  chocolate?: boolean;
  auto_scene?: boolean;
  page_size?: number | null;
  entries: (string | null)[];
  channel: number;
  input: string;
};

type Rig = { id: string; name: string };
const field =
  'min-h-touch w-full min-w-0 rounded-lg border border-input bg-background px-2 text-sm';
const pageNumber = (page: number) => String(page).padStart(2, '0');

/** Per-port program layout. Changes are previews until the whole layout is saved.
 * @see docs/interface.md
 */
export function BankPrograms({
  input,
  name,
  channel,
  rigs,
  readStageLayout,
  profile,
  disabled,
  onSave,
}: {
  input: string;
  name: string;
  channel: number;
  rigs: Rig[];
  readStageLayout?: () => Promise<(string | null)[]>;
  profile?: Layout;
  disabled: boolean;
  onSave: (layout: Layout | null) => void;
}) {
  const [mode, setMode] = useState(
    !profile ? 'off' : profile.chocolate ? 'chocolate' : 'custom',
  );
  const [scenes, setScenes] = useState(profile?.scenes ?? 4);
  const [count, setCount] = useState(profile?.entries.length ?? 4);
  const [pages, setPages] = useState(
    profile?.chocolate ? Math.max(1, Math.ceil(profile.entries.length / 4)) : 1,
  );
  const [pageSize, setPageSize] = useState(profile?.page_size ?? 0);
  const [wireChannel, setWireChannel] = useState(profile?.channel ?? 1);
  const [automatic, setAutomatic] = useState(profile?.auto_scene ?? false);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState('');
  async function previewStage() {
    if (!readStageLayout) return;
    setReading(true);
    setNotice('');
    try {
      const slots = await readStageLayout();
      const matched = slots.filter(Boolean).length;
      if (!matched) {
        setNotice('Add Stage 32 presets in Library → Gapless Bank first.');
        return;
      }
      setPages(8);
      setAutomatic(true);
      setAssigned(slots);
      setNotice(
        `Stage 32 matched ${matched} of 32. Review unassigned switches before saving. Saving replaces this input’s layout.`,
      );
    } catch {
      setNotice('Could not check Stage 32 presets. Try again.');
    } finally {
      setReading(false);
    }
  }
  const [assigned, setAssigned] = useState(
    profile?.entries ?? rigs.map((r) => r.id),
  );
  const chocolate = mode === 'chocolate';
  const size = chocolate ? pages * 4 : count;
  const firstRigPage = automatic ? 1 : 2;
  const first = chocolate ? (firstRigPage - 1) * 4 : scenes;
  const layout: Layout | null =
    mode === 'off'
      ? null
      : {
          input,
          channel: channel || wireChannel,
          chocolate,
          ...(automatic && size > 0 ? { auto_scene: true } : {}),
          ...(!chocolate && size > 0 && pageSize > 0
            ? { page_size: pageSize }
            : {}),
          scenes: first,
          entries: Array.from({ length: size }, (_, i) => assigned[i] ?? null),
        };
  const changed = layout
    ? !profile ||
      profile.channel !== layout.channel ||
      !!profile.chocolate !== chocolate ||
      !!profile.auto_scene !== !!layout.auto_scene ||
      (profile.page_size ?? undefined) !== layout.page_size ||
      profile.scenes !== first ||
      profile.entries.length !== size ||
      profile.entries.some((id, i) => layout.entries[i] !== id)
    : !!profile;
  const invalid = first + size > 128 || first + size === 0;
  const outOfOrder =
    !invalid &&
    rigs.length > 0 &&
    layout?.entries.some((id, i) => id !== (rigs[i]?.id ?? null));
  return (
    <fieldset disabled={disabled || reading} className="grid min-w-0 gap-3">
      <legend className="mb-1 text-sm font-semibold break-all">{name}</legend>
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_7rem]">
        <Label className="grid min-w-0 gap-1">
          Program layout
          <select
            className={field}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="off">Set list and preset mappings</option>
            <option value="chocolate">Chocolate 1 · scenes and rigs</option>
            <option value="custom">Custom · consecutive programs</option>
          </select>
        </Label>
        {layout && (
          <Label className="grid gap-1">
            Channel
            <select
              className={field}
              disabled={channel !== 0}
              value={layout.channel}
              onChange={(e) => setWireChannel(Number(e.target.value))}
            >
              {Array.from({ length: 16 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </Label>
        )}
      </div>
      {layout && (
        <>
          {chocolate ? (
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <Label className="grid min-w-28 gap-1">
                Rig pages
                <select
                  className={field}
                  value={pages}
                  onChange={(e) => setPages(Number(e.target.value))}
                >
                  {Array.from({ length: 31 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </Label>
              <Caption className="min-w-0 flex-1 basis-56">
                {!automatic && 'Page 01 · A–D select scenes 1–4. '}
                {pages === 1
                  ? `Page ${pageNumber(firstRigPage)} selects rigs.`
                  : `Pages ${pageNumber(firstRigPage)}–${pageNumber(firstRigPage + pages - 1)} select rigs.`}{' '}
                {automatic &&
                  'After choosing a rig with scenes, A–D select its scenes on the same page. '}
                Press C+D for the next page and A+B for the previous page. This
                layout reserves CC 2 and 3.
              </Caption>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Label className="grid gap-1">
                Scene programs
                <select
                  className={field}
                  value={scenes}
                  onChange={(e) => setScenes(Number(e.target.value))}
                >
                  {Array.from({ length: 65 }, (_, i) => (
                    <option key={i}>{i}</option>
                  ))}
                </select>
              </Label>
              <Label className="grid gap-1">
                Rig programs
                <select
                  className={field}
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                >
                  {Array.from({ length: 129 }, (_, i) => (
                    <option key={i}>{i}</option>
                  ))}
                </select>
              </Label>
              {count > 0 && (
                <Label className="col-span-2 grid min-w-0 gap-1">
                  Rig switches per page
                  <select
                    className={field}
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                  >
                    <option value={0}>All rig programs on one page</option>
                    {Array.from({ length: 128 }, (_, i) => (
                      <option value={i + 1} key={i}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </Label>
              )}
            </div>
          )}
          {size > 0 && (
            <ControllerSceneMode
              name={name}
              chocolate={chocolate}
              automatic={automatic}
              onChange={setAutomatic}
              disabled={disabled}
            />
          )}
          {chocolate && readStageLayout && (
            <div className="grid justify-items-start gap-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void previewStage()}
              >
                {reading ? 'Checking presets…' : 'Preview Stage 32'}
              </Button>
              <Caption role="status">
                {notice ||
                  'Eight Auto Scene pages. Missing presets leave their switches unassigned.'}
              </Caption>
            </div>
          )}
          <Caption>
            On channel {layout.channel}, Program Changes replace set-list recall
            and mapped program shortcuts.{' '}
            {first > 0 && (
              <>Programs 1–{first} select scenes in the current rig. </>
            )}
            Only prepared rigs can play. Unassigned programs leave the sound
            alone.
          </Caption>
          {invalid ? (
            <Caption role="alert">
              Choose between 1 and 128 programs in total.
            </Caption>
          ) : (
            <div className="grid max-h-80 min-w-0 gap-2 overflow-y-auto sm:grid-cols-2">
              {layout.entries.map((id, i) => (
                <Label className="grid min-w-0 gap-1" key={i}>
                  {chocolate
                    ? `${pageNumber(firstRigPage + Math.floor(i / 4))} · ${String.fromCharCode(65 + (i % 4))} · `
                    : layout.page_size
                      ? `Page ${pageNumber(1 + Math.floor(i / layout.page_size))} · `
                      : ''}
                  Program {first + i + 1}
                  <select
                    className={field}
                    value={id ?? ''}
                    onChange={(e) => {
                      const next = [...assigned];
                      next[i] = e.target.value || null;
                      setAssigned(next);
                    }}
                  >
                    <option value="">Unassigned</option>
                    {id && !rigs.some((r) => r.id === id) && (
                      <option value={id}>Removed from bank</option>
                    )}
                    {rigs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </Label>
              ))}
            </div>
          )}
          {!rigs.length && (
            <Caption>
              Add rigs to the Gapless Bank in Library to assign them here.
            </Caption>
          )}
          {outOfOrder && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setAssigned(rigs.slice(0, size).map((rig) => rig.id))
                }
              >
                Match bank order
              </Button>
              <Caption>
                {chocolate
                  ? `Preview up to ${size} rigs in bank order across A–D.`
                  : 'Preview the bank in rig program order.'}{' '}
                Save the layout to apply.
              </Caption>
            </div>
          )}
        </>
      )}
      <Button
        className="justify-self-start"
        size="sm"
        disabled={!changed || (!!layout && invalid)}
        onClick={() => onSave(layout)}
      >
        Save program layout
      </Button>
    </fieldset>
  );
}
