// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowLeft,
  ArrowRight,
  Copy,
  CopySimple,
  PencilSimple,
  Stack,
  Trash,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  ActionRow,
  FormField,
} from '@oxidal/design-system/components/form-layout';
import { Caption } from '@oxidal/design-system/components/text';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import {
  installedLv2,
  type Lv2Plugin,
  publishRig,
  type RigDocument,
  rigDocument,
  rigLibrary,
  type RigPage,
} from '../../api';
import { friendlyError } from '../../lib/friendlyError';
import {
  copySceneTo,
  deleteScene,
  duplicateScene,
  LAST_SCENE,
  MAX_SCENES,
  moveScene,
  renameScene,
  type SceneCopyPlan,
  sceneCopyPlan,
} from '../../sceneEdit';
import { readScenes } from '../../sceneFormat';
import { CopySceneBlock } from './CopySceneBlock';
import { rigBusy } from './mixedRigViewModel';
import type { RigViewProps } from './useMixedRigSession';

type Step =
  | { kind: 'menu' }
  | { kind: 'rename'; value: string }
  | { kind: 'delete' }
  | { kind: 'last' }
  | { kind: 'copy-block' }
  | { kind: 'copy' };

/**
 * The scene menu (⋯ or hold a pad, or Scene ⋯ for the playing scene):
 * Rename, Duplicate scene, Copy one block, Copy to preset, Move and Delete.
 * Each change saves the preset through the scene save path; MIDI bindings
 * name the scene, so they follow it when it moves. The last scene
 * cannot be deleted. Copy to preset… shows what is skipped before
 * anything is copied.
 * @see docs/interface.md
 */
export function SceneMenu({
  rig,
  vm,
  sceneId,
  onClose,
  onDone,
}: RigViewProps & {
  sceneId: string;
  onClose: () => void;
  /** A plain-language result for the scene status line. */
  onDone: (message: string) => void;
}) {
  const [step, setStep] = useState<Step>({ kind: 'menu' });
  const scenes = vm.state.control?.scenes?.scenes ?? [];
  const index = scenes.findIndex((s) => s.id === sceneId);
  const scene = scenes[index];
  if (!scene) return null;
  const pending = vm.draftCount > 0 || vm.sceneMixChanged;
  const blocked = rigBusy(vm, rig) || pending;
  /** Saves the preset with one scene change, then reports it. */
  const save = (make: Parameters<typeof rig.rebuild>[0], message: string) => {
    onClose();
    const before = rig.current.current?.configured?.revision;
    void Promise.resolve(rig.rebuild(make, { keepScene: true })).then(() => {
      // Only a saved change is reported; a failure shows its own error.
      if (rig.current.current?.configured?.revision !== before) onDone(message);
    });
  };
  if (step.kind === 'rename')
    return (
      <AdjustmentDialog title="Rename scene" onCancel={onClose}>
        <form
          className="grid min-w-0 items-start gap-3 [&>button]:max-w-full [&>button]:justify-self-start"
          onSubmit={(event) => {
            event.preventDefault();
            const label = step.value.trim();
            if (!label) return;
            save(
              ({ opened, live, name }) =>
                renameScene(opened, sceneId, label, live, name),
              `Renamed scene ${index + 1} to ${label}.`,
            );
          }}
        >
          <FormField>
            <span>Scene name</span>
            <input
              // Typing replaces the old name.
              onFocus={(event) => event.currentTarget.select()}
              className="h-11 w-full rounded-md border border-input bg-card px-3"
              value={step.value}
              maxLength={128}
              autoFocus
              onChange={(event) =>
                setStep({ kind: 'rename', value: event.target.value })
              }
            />
          </FormField>
          <ActionRow>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!step.value.trim()}>
              Rename
            </Button>
          </ActionRow>
        </form>
      </AdjustmentDialog>
    );
  if (step.kind === 'last')
    return (
      <AdjustmentDialog title="Cannot delete" onCancel={onClose}>
        <p role="alert">{LAST_SCENE}</p>
        <ActionRow>
          <Button onClick={onClose}>OK</Button>
        </ActionRow>
      </AdjustmentDialog>
    );
  if (step.kind === 'delete')
    return (
      <AdjustmentDialog
        title={`Delete scene "${scene.name}"?`}
        onCancel={onClose}
      >
        <p>Its MIDI binding is removed too.</p>
        <ActionRow>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              save(
                ({ opened, live, name }) =>
                  deleteScene(
                    opened,
                    sceneId,
                    rig.current.current?.control?.scene ?? undefined,
                    live,
                    name,
                  ),
                `Scene ${scene.name} deleted.`,
              )
            }
          >
            Delete
          </Button>
        </ActionRow>
      </AdjustmentDialog>
    );
  if (step.kind === 'copy')
    return (
      <CopyToPreset
        source={rig.matching}
        sceneId={sceneId}
        sceneName={scene.name}
        rate={vm.state.configured?.stream?.input?.sample_rate ?? 48000}
        onClose={onClose}
        onDone={onDone}
      />
    );
  if (step.kind === 'copy-block')
    return rig.matching ? (
      <CopySceneBlock
        document={rig.matching}
        sourceId={sceneId}
        sourceName={scene.name}
        rate={vm.state.configured?.stream.input.sample_rate ?? 48000}
        onClose={onClose}
        onDone={onDone}
      />
    ) : null;
  const MENU_ICON: Record<string, React.ReactNode> = {
    Rename: <PencilSimple aria-hidden="true" />,
    'Duplicate scene': <Copy aria-hidden="true" />,
    'Copy to preset…': <Stack aria-hidden="true" />,
    'Copy block settings…': <CopySimple aria-hidden="true" />,
    'Move left': <ArrowLeft aria-hidden="true" />,
    'Move right': <ArrowRight aria-hidden="true" />,
    'Delete…': <Trash aria-hidden="true" />,
  };
  const items: [string, () => void, boolean?][] = [
    ['Rename', () => setStep({ kind: 'rename', value: scene.name })],
    [
      'Duplicate scene',
      () =>
        save(
          ({ opened, live, name }) =>
            duplicateScene(opened, sceneId, live, name).publish,
          `Duplicated as scene ${index + 2}.`,
        ),
      scenes.length >= MAX_SCENES,
    ],
    ['Copy to preset…', () => setStep({ kind: 'copy' }), !rig.matching],
    [
      'Copy block settings…',
      () => setStep({ kind: 'copy-block' }),
      !rig.matching || rig.sourceOrigin !== 'mine' || scenes.length < 2,
    ],
    [
      'Move left',
      () =>
        save(
          ({ opened, live, name }) =>
            moveScene(opened, sceneId, -1, live, name),
          'Moved. MIDI bindings follow the scene, not its position.',
        ),
      index === 0,
    ],
    [
      'Move right',
      () =>
        save(
          ({ opened, live, name }) => moveScene(opened, sceneId, 1, live, name),
          'Moved. MIDI bindings follow the scene, not its position.',
        ),
      index === scenes.length - 1,
    ],
    [
      'Delete…',
      () => setStep({ kind: scenes.length <= 1 ? 'last' : 'delete' }),
    ],
  ];
  return (
    <AdjustmentDialog
      title={`Scene ${index + 1}: ${scene.name}`}
      onCancel={onClose}
    >
      <div
        className="grid divide-y divide-border [&>button]:h-auto [&>button]:justify-start [&>button]:rounded-none [&>button]:py-2.5 [&>button]:text-left [&>button]:whitespace-normal"
        role="menu"
        aria-label={`Scene ${scene.name}`}
      >
        {items.map(([label, run, off]) => (
          <Button
            variant="ghost"
            key={label}
            type="button"
            role="menuitem"
            disabled={!!off || (blocked && label !== 'Copy to preset…')}
            onClick={run}
          >
            {MENU_ICON[label]}
            {label}
          </Button>
        ))}
      </div>
      {pending && (
        <Caption>
          Save or discard your scene updates first to change the scenes.
        </Caption>
      )}
      <Caption>MIDI bindings follow the scene, not its position.</Caption>
    </AdjustmentDialog>
  );
}

/**
 * Copy to preset…: choose a preset in Mine, see what differs, then copy.
 * Settings are named by their label; the effects catalog adds named values.
 */
function CopyToPreset({
  source,
  sceneId,
  sceneName,
  rate,
  onClose,
  onDone,
}: {
  source: RigDocument | null;
  sceneId: string;
  sceneName: string;
  /** The stream's sample rate, for the effects catalog. */
  rate: number;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [targets, setTargets] = useState<RigPage['presets'] | null>(null);
  const [chosen, setChosen] = useState('');
  const [target, setTarget] = useState<RigDocument | null>(null);
  const [plan, setPlan] = useState<SceneCopyPlan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [plugins, setPlugins] = useState<Lv2Plugin[] | null>(null);
  useEffect(() => {
    let alive = true;
    // Without the catalog, settings are still named by their label.
    void Promise.resolve()
      .then(() => installedLv2(rate))
      .then((list) => alive && setPlugins(list ?? []))
      .catch(() => alive && setPlugins([]));
    return () => {
      alive = false;
    };
  }, [rate]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const found: RigPage['presets'] = [];
      let after: string | undefined;
      for (let page = 0; page < 20; page++) {
        const result = await rigLibrary(after);
        found.push(...result.presets);
        if (!result.next) break;
        after = result.next;
      }
      return found;
    })()
      .then((presets) => {
        if (!alive) return;
        setTargets(
          presets.filter(
            (p) =>
              p.origin === 'mine' &&
              (p.scenes?.length ?? 0) > 0 &&
              p.revision !== source?.revision,
          ),
        );
      })
      .catch((cause: unknown) => {
        if (alive) setError(friendlyError(cause, 'read your presets'));
      });
    return () => {
      alive = false;
    };
  }, [source?.revision]);
  useEffect(() => {
    // The plan waits for the catalog, which settles to empty if it fails.
    if (!chosen || !source || !plugins) return;
    let alive = true;
    void rigDocument(chosen)
      .then((document) => {
        if (!alive) return;
        setTarget(document);
        setPlan(sceneCopyPlan(source, sceneId, document, plugins));
      })
      .catch((cause: unknown) => {
        if (alive) setError(friendlyError(cause, 'read that preset'));
      });
    return () => {
      alive = false;
    };
  }, [chosen, source, sceneId, plugins]);
  async function copy() {
    if (!source || !target) return;
    setBusy(true);
    setError('');
    try {
      await publishRig(copySceneTo(source, sceneId, target));
      const count =
        readScenes<{ scenes?: unknown[] }>(target.manifest)?.scenes?.length ??
        0;
      onClose();
      onDone(
        `"${sceneName}" copied to ${target.manifest.name} as scene ${count + 1}.`,
      );
    } catch (cause) {
      setError(friendlyError(cause, 'copy this scene'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AdjustmentDialog title="Copy to preset" onCancel={onClose}>
      <div className="grid min-w-0 items-start gap-3 [&>button]:max-w-full [&>button]:justify-self-start">
        <FormField>
          <span>Copy &apos;{sceneName}&apos; to</span>
          <select
            className="h-11 w-full rounded-md border border-input bg-card px-3"
            value={chosen}
            disabled={!targets?.length}
            onChange={(event) => {
              setPlan(null);
              setTarget(null);
              setError('');
              setChosen(event.target.value);
            }}
          >
            <option value="">Choose a preset…</option>
            {(targets ?? []).map((p) => (
              <option key={p.revision} value={p.revision}>
                {p.name}
              </option>
            ))}
          </select>
        </FormField>
        {targets && !targets.length && (
          <Caption>No other preset in Mine has scenes to copy into.</Caption>
        )}
        {plan && (
          <ul className="grid gap-1" aria-label="What copies">
            {plan.refused ? (
              <li role="alert">{plan.refused}</li>
            ) : plan.exact ? (
              <li>✓ Same blocks: settings copy exactly.</li>
            ) : (
              <>
                {plan.skipped.map((line) => (
                  <li key={line}>⚠ {line}</li>
                ))}
                {plan.kept.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </>
            )}
          </ul>
        )}
        {error && <p role="alert">{error}</p>}
        <ActionRow>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!plan || !!plan.refused || busy}
            onClick={() => void copy()}
          >
            Copy
          </Button>
        </ActionRow>
      </div>
    </AdjustmentDialog>
  );
}
