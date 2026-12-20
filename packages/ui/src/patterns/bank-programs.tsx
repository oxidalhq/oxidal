import { useState } from 'react';

import { Button } from '../components/ui/button';
import { Caption, Label } from '../components/ui/text';

type Layout = {
  scenes: number;
  chocolate?: boolean;
  entries: (string | null)[];
  channel: number;
  input: string;
};

type Rig = { id: string; name: string };
const field =
  'min-h-touch w-full min-w-0 rounded-lg border border-input bg-background px-2 text-sm';

/** Per-port program layout. Changes are previews until the whole layout is saved.
 * @see docs/interface.md
 */
export function BankPrograms({
  input,
  name,
  channel,
  rigs,
  profile,
  disabled,
  onSave,
}: {
  input: string;
  name: string;
  channel: number;
  rigs: Rig[];
  profile?: Layout;
  disabled: boolean;
  onSave: (layout: Layout | null) => void;
}) {
  const [mode, setMode] = useState(
    !profile ? 'off' : profile.chocolate ? 'chocolate' : 'custom',
  );
  const [scenes, setScenes] = useState(profile?.scenes ?? 4);
  const [count, setCount] = useState(profile?.entries.length ?? 4);
  const [wireChannel, setWireChannel] = useState(profile?.channel ?? 1);
  const [assigned, setAssigned] = useState(
    profile?.entries ?? rigs.map((r) => r.id),
  );
  const chocolate = mode === 'chocolate';
  const size = chocolate ? 4 : count;
  const first = chocolate ? 4 : scenes;
  const layout: Layout | null =
    mode === 'off'
      ? null
      : {
          input,
          channel: channel || wireChannel,
          chocolate,
          scenes: first,
          entries: Array.from({ length: size }, (_, i) => assigned[i] ?? null),
        };
  const changed = layout
    ? !profile ||
      profile.channel !== layout.channel ||
      !!profile.chocolate !== chocolate ||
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
    <fieldset disabled={disabled} className="grid min-w-0 gap-3">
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
            <Caption>
              Page 01 · A–D select scenes 1–4. Press C+D to reach page 02 for
              rigs. Press A+B to return. For rigs without scenes, stay on 02.
              Higher pages are unassigned. This layout reserves CC 2 and 3.
            </Caption>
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
                  {chocolate && <> {String.fromCharCode(65 + i)} · </>}Program{' '}
                  {first + i + 1}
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
                  ? 'Preview the first four rigs on A–D.'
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
