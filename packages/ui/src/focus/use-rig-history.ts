// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useRef, useState } from 'react';

import { blocksOf, updateBlock } from '../lib/route';
import { applyScene, setSceneValue, splitSceneEdit } from '../lib/scene';
import type { SceneModel } from '../widgets/scene-editor';
import type { Block } from './rig-model';
import { asModel, type Preset, quick, type Sound } from './session-model';

type Snapshot = { sound: Sound; past: Sound[]; future: Sound[] };
export type Version = { name: string; isDefault?: boolean; sound: Sound };
export function useRigHistory(
  preset: Preset,
  locked: boolean,
  versions: Version[],
  save: (versions: Version[]) => void,
) {
  const [version, setVersion] = useState(
    Math.max(
      0,
      versions.findIndex((v) => v.isDefault),
    ),
  );
  const saved = versions[version]!.sound;
  const [state, setState] = useState<Snapshot>({
    sound: saved,
    past: [],
    future: [],
  });
  const { sound, past, future } = state;
  const [sceneId, setSceneId] = useState(
    saved.scenes[preset.id === 'show' ? 6 : 0]?.id,
  );
  const scene = sound.scenes.find((s) => s.id === sceneId) ?? sound.scenes[0];
  const [local, setLocal] = useState(true);
  const [compare, setCompare] = useState(false);
  const gesture = useRef<Snapshot | null>(null);
  const playing = compare ? saved : sound;
  const [stomps, setStomps] = useState<Record<string, boolean>>({});
  const recalled = applyScene(
    playing.route,
    playing.scenes.find((s) => s.id === scene?.id),
  );
  const shown = compare
    ? recalled
    : Object.entries(stomps).reduce(
        (route, [id, on]) => updateBlock(route, id, (b) => ({ ...b, on })),
        recalled,
      );
  const blocks = blocksOf(shown);
  function edit(change: Partial<Sound> | ((s: Sound) => Sound)) {
    if (locked || compare) return;
    const before = gesture.current;
    setState((old) => ({
      sound:
        typeof change === 'function'
          ? change(old.sound)
          : { ...old.sound, ...change },
      past: [...(before ?? old).past.slice(-49), (before ?? old).sound],
      future: [],
    }));
  }
  function recall(id: string) {
    if (!gesture.current) {
      setStomps({});
      setSceneId(id);
    }
  }
  function alterScene(s: Sound, fn: (m: SceneModel) => SceneModel) {
    return {
      ...s,
      scenes: s.scenes.map((m) => (m.id === scene?.id ? fn(m) : m)),
    };
  }
  function change(
    id: string,
    values: Record<string, number>,
    enabled?: boolean,
  ) {
    if (locked || compare) return;
    if (enabled !== undefined && id in stomps)
      setStomps((old) => {
        const rest = { ...old };
        delete rest[id];
        return rest;
      });
    edit((s) => {
      if (scene && local)
        return alterScene(s, (m) => {
          let result =
            enabled === undefined
              ? m
              : { ...m, on: { ...m.on, [id]: enabled } };
          for (const [key, value] of Object.entries(values))
            result = setSceneValue(result, id, key, value);
          return result;
        });
      return {
        ...s,
        route: updateBlock(s.route, id, (b) => ({
          ...b,
          on: enabled ?? b.on,
          controls: b.controls.map((c) =>
            c.id in values ? { ...c, value: values[c.id]! } : c,
          ),
        })),
        scenes: s.scenes.map((m) => {
          const on = { ...m.on };
          if (enabled !== undefined) delete on[id];
          let result = { ...m, on };
          for (const key of Object.keys(values))
            if (result.values?.[id]?.[key] !== undefined)
              result = setSceneValue(result, id, key, null);
          return result;
        }),
      };
    });
  }
  function controls(block: Block) {
    const id = block.id;
    return {
      block,
      locked: locked || compare,
      begin: () => {
        gesture.current = state;
      },
      end: () => {
        gesture.current = null;
      },
      cancel: () => {
        if (gesture.current) setState(gesture.current);
        gesture.current = null;
      },
      update: (patch: Partial<Block>) => {
        if (patch.namSize !== undefined && block.namSize !== undefined) {
          edit((s) => ({
            ...s,
            route: updateBlock(s.route, id, (b) => ({
              ...b,
              namSize: patch.namSize,
            })),
          }));
          return;
        }
        if (patch.gear?.tone && patch.gear.tone === block.gear.tone) {
          const gear = patch.gear;
          edit((s) => ({
            ...s,
            route: updateBlock(s.route, id, (b) => ({
              ...b,
              selectedModel: gear.model,
            })),
          }));
          return;
        }
        if (patch.gear) {
          const model = asModel({ ...block, namSize: undefined, ...patch });
          edit((s) => ({
            ...s,
            route: updateBlock(s.route, id, () => model),
            scenes: s.scenes.map((m) => {
              const values = { ...m.values };
              delete values[id];
              return { ...m, values };
            }),
          }));
          return;
        }
        const values: Record<string, number> = {};
        patch.values?.forEach((v, i) => {
          const key = block.ports?.[i]?.id;
          if (key && block.values[i] !== v) values[key] = v;
        });
        change(id, values, patch.enabled);
      },
    };
  }
  function load(i: number) {
    setStomps({});
    setVersion(i);
    setCompare(false);
    setState({ sound: versions[i]!.sound, past: [], future: [] });
  }
  function commit(name?: string) {
    if (locked || compare) return;
    const next = name
      ? [...versions, { name, sound }]
      : versions.map((v, i) => (i === version ? { ...v, sound } : v));
    save(next);
    if (name) setVersion(next.length - 1);
    setState({ sound, past: [], future: [] });
  }
  const savedBlocks = new Map(blocksOf(saved.route).map((b) => [b.id, b]));
  const currentBlocks = new Map(blocksOf(sound.route).map((b) => [b.id, b]));
  return {
    sound,
    saved,
    shown,
    blocks,
    rig: blocks.map((block) => {
      const id = block.id;
      const prior = savedBlocks.get(id);
      const current = currentBlocks.get(id);
      const unsaved =
        sound !== saved &&
        (JSON.stringify(prior) !== JSON.stringify(current) ||
          sound.scenes.some((scene) => {
            const original = saved.scenes.find((s) => s.id === scene.id);
            return (
              original &&
              (original.on[id] !== scene.on[id] ||
                JSON.stringify(original.values?.[id]) !==
                  JSON.stringify(scene.values?.[id]))
            );
          }));
      return { ...quick(block), unsaved };
    }),
    scene,
    edit,
    change,
    stomp: (id: string, on: boolean) => {
      if (!compare) setStomps((prev) => ({ ...prev, [id]: on }));
    },
    tree: scene && local ? recalled : playing.route,
    editTree: (next: Sound['route']) => {
      if (!scene || !local) return edit({ route: next });
      const result = splitSceneEdit(next, sound.route, scene);
      edit({
        route: result.route,
        scenes: sound.scenes.map((m) => (m.id === scene.id ? result.scene : m)),
      });
    },
    band: (
      id: string,
      index: number,
      value: NonNullable<(typeof blocks)[number]['bands']>[number],
    ) =>
      edit((old) => ({
        ...old,
        route: updateBlock(old.route, id, (b) => ({
          ...b,
          bands: b.bands?.map((v, i) => (index === i ? value : v)),
        })),
      })),
    controls,
    local,
    setLocal,
    recall,
    version,
    load,
    commit,
    compare,
    setCompare,
    edited: sound !== saved,
    editing: () => !!gesture.current,
    canUndo: !!past.length && !locked && !compare,
    canRedo: !!future.length && !locked && !compare,
    undo: () => {
      if (past.length && !locked && !compare)
        setState({
          sound: past.at(-1)!,
          past: past.slice(0, -1),
          future: [sound, ...future],
        });
    },
    redo: () => {
      if (future.length && !locked && !compare)
        setState({
          sound: future[0]!,
          past: [...past, sound],
          future: future.slice(1),
        });
    },
  };
}
export type Session = ReturnType<typeof useRigHistory>;
