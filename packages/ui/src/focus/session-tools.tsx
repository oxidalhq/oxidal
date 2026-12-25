// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { diffRoutes } from '../lib/route-diff';
import { SceneChange } from '../widgets/scene-change';
import { SceneEditor, type SceneModel } from '../widgets/scene-editor';
import { ChangeList, CompareToggle, VersionPicker } from '../widgets/versions';
import { sceneEdits } from './scene-delta';
import { SceneNotes } from './scene-review';
import { type Preset, presets, type Sound } from './session-model';
import type { Session, Version } from './use-rig-history';

export function PresetList({
  active,
  choose,
}: {
  active: Preset;
  choose: (p: Preset) => void;
}) {
  return (
    <FocusPresetList presets={presets} active={active} choose={choose} steps />
  );
}

export function FocusPresetList<T extends { id: string; name: string }>({
  presets,
  active,
  choose,
  steps = false,
  detail,
}: {
  presets: T[];
  active: T | undefined;
  choose: (preset: T) => void;
  steps?: boolean;
  detail?: (preset: T) => string;
}) {
  const [q, search] = useState('');
  const index = active ? presets.indexOf(active) : -1;
  const found = presets.filter((p) =>
    p.name.toLowerCase().includes(q.toLowerCase().trim()),
  );
  return (
    <div className="grid gap-2">
      {steps && index >= 0 && (
        <div className="grid grid-cols-2 gap-2 min-[680px]:hidden">
          <Button
            variant="outline"
            disabled={index === 0}
            onClick={() => choose(presets[index - 1]!)}
          >
            Previous preset
          </Button>
          <Button
            variant="outline"
            disabled={index === presets.length - 1}
            onClick={() => choose(presets[index + 1]!)}
          >
            Next preset
          </Button>
        </div>
      )}
      <input
        aria-label="Find a preset"
        className="min-h-touch rounded-pad border px-3"
        placeholder="Find a preset…"
        type="search"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {found.map((p) => (
        <Button
          key={p.id}
          className="justify-between"
          aria-pressed={active === p}
          variant={p === active ? 'default' : 'ghost'}
          onClick={() => choose(p)}
        >
          {p.name}
          {detail && <span className="text-xs">{detail(p)}</span>}
        </Button>
      ))}
      {!found.length && <p>No matching presets</p>}
    </div>
  );
}

export function VersionTools({
  session: s,
  preset,
  versions,
  save,
}: {
  session: Session;
  preset: Preset;
  versions: Version[];
  save: (v: Version[]) => void;
}) {
  const changes = diffRoutes(s.saved.route, s.sound.route);
  return (
    <div className="grid gap-4">
      <VersionPicker
        presetName={preset.name}
        versions={versions.map((v, i) => ({
          ...v,
          id: String(i),
          isDefault: v.isDefault,
        }))}
        current={String(s.version)}
        changes={
          s.edited ? Math.max(changes.length + sceneEdits(s).length, 1) : 0
        }
        onSelect={(id) => s.load(Number(id))}
        onSave={() => s.commit()}
        onSaveAs={(name) => s.commit(name)}
        onMakeDefault={(id) =>
          save(versions.map((v, i) => ({ ...v, isDefault: String(i) === id })))
        }
        onDiscard={() => s.load(s.version)}
      />
      <CompareToggle
        value={s.compare ? 'saved' : 'edited'}
        onChange={(v) => s.setCompare(v === 'saved')}
      />
      {changes.length > 0 && <ChangeList changes={changes} />}
      {s.saved.settings !== s.sound.settings && <p>Preset settings changed</p>}
      {s.saved.balance !== s.sound.balance && <p>Path mix changed</p>}
      <SceneNotes session={s} />
      <p className="text-sm text-muted-foreground">
        Saved versions last for this Storybook session.
      </p>
    </div>
  );
}

export function SceneTools({
  session: s,
  close,
}: {
  session: Session;
  close: () => void;
}) {
  const [draft, setDraft] = useState(s.sound);
  const [id, select] = useState(s.scene?.id);
  const active = draft.scenes.find((m) => m.id === id) ?? draft.scenes[0];
  const [confirm, setConfirm] = useState(false);
  const created = useRef<string | null>(null);
  function scenes(next: SceneModel[]) {
    if (
      next.length > draft.scenes.length &&
      next.at(-1)?.id.startsWith('scene-')
    ) {
      created.current = crypto.randomUUID();
      next = [...next.slice(0, -1), { ...next.at(-1)!, id: created.current }];
    }
    setDraft((old) => ({ ...old, scenes: next }));
  }
  function update(changes: Partial<Sound>) {
    setDraft((old) => ({ ...old, ...changes }));
  }
  function duplicate() {
    if (!active) return;
    const copy = {
      ...active,
      id: crypto.randomUUID(),
      name: active.name + ' copy',
    };
    scenes([...draft.scenes, copy]);
    select(copy.id);
  }
  function shift(d: number) {
    if (!active) return;
    const next = draft.scenes.slice();
    const i = next.indexOf(active);
    next.splice(i, 1);
    next.splice(i + d, 0, active);
    scenes(next);
  }
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {active && (
          <>
            <input
              className="min-w-0 flex-1 rounded-pad border p-2"
              aria-label="Scene name"
              value={active.name}
              onChange={(e) =>
                scenes(
                  draft.scenes.map((m) =>
                    m === active ? { ...m, name: e.target.value } : m,
                  ),
                )
              }
            />
            <Button variant="outline" onClick={duplicate}>
              Duplicate scene
            </Button>
            <Button
              variant="outline"
              disabled={active === draft.scenes[0]}
              onClick={() => shift(-1)}
            >
              Move left
            </Button>
            <Button
              variant="outline"
              disabled={active === draft.scenes.at(-1)}
              onClick={() => shift(1)}
            >
              Move right
            </Button>
            <Button
              variant="outline"
              disabled={draft.scenes.length <= 1}
              onClick={() => setConfirm(true)}
            >
              Delete scene
            </Button>
          </>
        )}
      </div>
      {confirm && active && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          Delete {active.name}?
          <Button variant="outline" onClick={() => setConfirm(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              scenes(draft.scenes.filter((m) => m !== active));
              setConfirm(false);
            }}
          >
            Delete
          </Button>
        </div>
      )}
      <SceneEditor
        route={draft.route}
        scenes={draft.scenes}
        onRoute={(route) => update({ route })}
        onScenes={scenes}
        active={active?.id ?? null}
        onSelect={(id) => {
          select(created.current ?? id);
          created.current = null;
        }}
      />
      <SceneChange
        value={draft.transition}
        onChange={(transition) => update({ transition })}
      />
      <div className="sticky bottom-0 flex justify-end gap-2 bg-card py-2">
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button
          disabled={draft.scenes.some((m) => !m.name.trim()) || confirm}
          onClick={() => {
            if (draft !== s.sound) s.edit(draft);
            if (active) s.recall(active.id);
            close();
          }}
        >
          Apply scenes
        </Button>
      </div>
    </div>
  );
}
