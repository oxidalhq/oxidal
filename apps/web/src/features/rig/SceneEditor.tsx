// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowsLeftRight,
  DotsThree,
  GridFour,
  Note,
  SlidersHorizontal,
} from '@phosphor-icons/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Badge } from '@oxidal/design-system/components/badge';
import { Button } from '@oxidal/design-system/components/button';
import {
  ActionRow,
  FormField,
} from '@oxidal/design-system/components/form-layout';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@oxidal/design-system/components/popover';
import { Caption } from '@oxidal/design-system/components/text';
import { playingCue } from '@oxidal/design-system/patterns/gig-guides';
import { SceneNote } from '@oxidal/design-system/patterns/scene-note';
import { DockableSheet } from '@oxidal/design-system/patterns/tool-dock';
import {
  ActionCard,
  ActionCards,
  ToolRow,
} from '@oxidal/design-system/widgets/action-card';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import { sceneNotes } from '../../api';
import { setCommands } from '../../commandStore';
import { CompareScenes } from '../../CompareScenes';
import { friendlyError } from '../../lib/friendlyError';
import { Morph } from '../../Morph';
import { SceneChange } from '../../SceneChange';
import { startScenes } from '../../sceneEdit';
import { readScenes } from '../../sceneFormat';
import { nativeBypassKey } from '../../sceneNativeBypass';
import { ScenePads } from '../../ScenePads';
import { rigBusy } from './mixedRigViewModel';
import { SceneSettings } from './SceneEditorControls';
import { SceneMenu } from './SceneEditorMenu';
import { useSceneSettings } from './SceneEditorSettings';
import { SceneGrid } from './SceneGrid';
import { NativeSceneSettings } from './SceneNativeSettings';
import { useNativeSceneSettings } from './SceneNativeSettingsState';
import { PrepareSleepingBranches, SleepingBranches } from './SleepingBranches';
import type { RigViewProps } from './useMixedRigSession';

/**
 * Scene pads and the current-scene panel: mix, Update scene, Save as new
 * scene and the save review for presets with scenes.
 * @see docs/interface.md
 */
export function SceneEditor({
  rig,
  vm,
  focus = false,
  stomps,
}: RigViewProps & {
  focus?: boolean;
  /** Focus: the stomp switches, among the panel's cards. */
  stomps?: ReactNode;
}) {
  const waiting = rigBusy(vm, rig) || rig.sceneSharing.conflict;
  const [menu, setMenu] = useState<string | null>(null);
  // A notice belongs to the preset it was about; another preset hides it.
  const preset = rig.displayName ?? rig.matching?.manifest.name ?? '';
  const [said, say] = useState({ text: '', preset: '' });
  const notice = said.preset === preset ? said.text : '';
  const setNotice = (text: string) => say({ text, preset });
  const sceneOptions = useRef<HTMLButtonElement>(null);
  const [compare, setCompare] = useState(false);
  const [note, setNote] = useState<{
    revision: string;
    id: string;
    name: string;
  }>();
  const [gridOpen, setGridOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const settings = useSceneSettings({ rig, vm });
  const nativeSettings = useNativeSceneSettings({ rig, vm });
  const {
    current,
    matching,
    namingScene,
    recallScene,
    saveReview,
    saveScenes,
    setNamingScene,
    setSaveReview,
    sceneUpdates,
    setSceneDraft,
    setSceneUpdates,
  } = rig;
  const {
    addedScenes,
    draftCount,
    drafts,
    editingScene,
    editingSceneGains,
    sceneMix,
    sceneMixChanged,
    state,
  } = vm;
  const session = state.control?.session;
  /** Effect settings drafted with Update scene, kept with the scene draft. */
  const draftedControls =
    sceneUpdates?.session === session ? (sceneUpdates?.controls ?? {}) : {};
  const pending = draftCount;
  const draftedBypass =
    sceneUpdates?.session === session ? (sceneUpdates?.bypass ?? {}) : {};
  const draftedNative =
    sceneUpdates?.session === session
      ? (sceneUpdates?.native_controls ?? {})
      : {};
  const draftedNativeBypass =
    sceneUpdates && sceneUpdates.session === session
      ? (sceneUpdates.native_bypass ?? {})
      : {};
  const changed = sceneMixChanged || settings.changed || nativeSettings.changed;
  const tooManySettings =
    settings.values().length + nativeSettings.values().length > 32;
  const withNativeSettings = (sceneId: string) => {
    const values = nativeSettings.values();
    return values.length
      ? { ...draftedNative, [sceneId]: values }
      : draftedNative;
  };
  const withSettings = (sceneId: string) => {
    const values = settings.values();
    return values.length
      ? { ...draftedControls, [sceneId]: values }
      : draftedControls;
  };
  const selectScene = (scene: string) => {
    const control = current.current?.control;
    if (control) {
      setSceneDraft({ session: control.session, scene });
      void recallScene(scene);
    }
  };
  // The one search lists these scenes while the Rig is showing.
  const selectLatest = useRef(selectScene);
  useEffect(() => {
    selectLatest.current = selectScene;
  });
  const sceneList = state.control?.scenes?.scenes;
  useEffect(() => {
    setCommands(
      'rig-scenes',
      (sceneList ?? []).map((scene, i) => ({
        id: `scene:${scene.id}`,
        group: 'Scenes',
        label: `Scene ${i + 1}: ${scene.name}`,
        keywords: 'scene recall',
        run: () => selectLatest.current(scene.id),
      })),
    );
    return () => setCommands('rig-scenes', null);
  }, [sceneList]);
  const offered = settings.offered.length + nativeSettings.offered.length;
  const toolLook = {
    size: 'sm',
    variant: focus ? 'secondary' : 'ghost',
  } as const;
  // Focus: a row of their own. Classic: in the menu beside the tabs.
  const sceneTools = (
    <>
      {editingScene && (
        <Button
          {...toolLook}
          onClick={() => {
            setOptionsOpen(false);
            setSettingsOpen(true);
          }}
        >
          <SlidersHorizontal aria-hidden="true" /> Scene settings
          {offered > 0 ? ` · ${offered}` : ''}
        </Button>
      )}
      {(state.control?.scenes?.scenes.length ?? 0) > 1 && (
        <Button
          {...toolLook}
          ref={focus ? sceneOptions : undefined}
          onClick={() => {
            setOptionsOpen(false);
            setCompare(true);
          }}
        >
          <ArrowsLeftRight aria-hidden="true" /> Compare scenes
        </Button>
      )}
      {editingScene && matching && (
        <Button
          {...toolLook}
          disabled={waiting}
          onClick={() => {
            setOptionsOpen(false);
            setNote({
              revision: matching.revision,
              id: editingScene.id,
              name: editingScene.name,
            });
          }}
        >
          <Note aria-hidden="true" /> Scene note
        </Button>
      )}
      {matching && (
        <SceneChange
          preset={matching.manifest.id}
          disabled={waiting}
          variant={toolLook.variant}
          trails={
            matching.manifest.extensions['urn:oxidal:authoring']
              ?.scene_tails === 'preserve'
          }
        />
      )}
    </>
  );
  return (
    <>
      <SceneGrid rig={rig} vm={vm} open={gridOpen} onOpenChange={setGridOpen} />
      {state.control?.branch_sleep && (
        <SleepingBranches
          control={state.control}
          disabled={waiting}
          onChange={(enabled) => {
            const control = rig.current.current?.control;
            if (control?.branch_sleep)
              void rig.command({
                kind: 'branch_sleep',
                command: {
                  session: control.session,
                  expected_revision: control.revision,
                  enabled,
                },
              });
          }}
        />
      )}
      {!state.control?.branch_sleep &&
        !!state.control?.branches?.length &&
        rig.revision && (
          <PrepareSleepingBranches
            key={rig.revision}
            revision={rig.revision}
            disabled={waiting || !!pending || changed}
            prepare={() =>
              void rig.rebuild(({ opened, name }) => ({
                manifest_json: JSON.stringify({ ...opened.manifest, name }),
                resources: Object.fromEntries(
                  opened.manifest.resources.map((resource) => [
                    resource.id,
                    {
                      kind: 'bundle',
                      revision: opened.revision,
                      resource: resource.id,
                    },
                  ]),
                ),
                prepare_sleep_branches: true,
              }))
            }
          />
        )}
      {rig.sceneSharing.conflict && (
        <div
          role="alert"
          className="grid gap-2 rounded-lg border border-border p-3"
        >
          <p>
            Your scene draft is kept in this browser. Review the other viewer’s
            changes before replacing the shared draft.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() =>
                void rig.sceneSharing
                  .retry()
                  .catch(() =>
                    rig.setError(
                      'The shared scene draft is unavailable. Your draft is kept here.',
                    ),
                  )
              }
            >
              Share my draft
            </Button>
            <Button variant="outline" onClick={rig.sceneSharing.discard}>
              Use shared draft
            </Button>
          </div>
        </div>
      )}
      {focus &&
        state.control &&
        !sceneList?.length &&
        matching &&
        (readScenes(matching.manifest) ? (
          <Caption>Waiting for the device to load the saved scenes.</Caption>
        ) : vm.nodes.some(
            (node) => node.kind === 'lv2' || node.kind === 'tone3000',
          ) ? (
          <FirstScenes
            key={matching.manifest.id}
            disabled={waiting}
            onCreate={(names) =>
              void rig.rebuild(
                ({ opened, live, name }) =>
                  startScenes(opened, names, live, name),
                { discoverPlugins: false, keepLiveSound: true },
              )
            }
          />
        ) : (
          <Caption>
            Add an effect or capture to the rig to create your first scene.
          </Caption>
        ))}
      {note && matching && matching.revision === note.revision && (
        <SceneNote
          name={note.name}
          factory={playingCue(
            matching.manifest.extensions['urn:oxidal:authoring']
              ?.factory_recipe,
            note.name,
          )}
          read={async () => {
            try {
              const result = await sceneNotes(note.revision);
              return {
                revision: result.revision,
                text: Object.hasOwn(result.notes, note.id)
                  ? result.notes[note.id]
                  : undefined,
              };
            } catch (error) {
              throw new Error(friendlyError(error, 'load the scene note'), {
                cause: error,
              });
            }
          }}
          save={async (expected, text) => {
            try {
              await sceneNotes(note.revision, undefined, {
                expected,
                scene: note.id,
                text,
              });
            } catch (error) {
              throw new Error(friendlyError(error, 'save the scene note'), {
                cause: error,
              });
            }
          }}
          close={() => setNote(undefined)}
        />
      )}
      {!!state.control?.scenes?.scenes.length && (
        <ScenePads
          extra={
            // Focus shows these tools below the tabs instead.
            !focus && (
              <Popover open={optionsOpen} onOpenChange={setOptionsOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    ref={sceneOptions}
                    aria-label="Scene options"
                    title="Edit scenes, scene settings and how scenes change"
                  >
                    <DotsThree weight="bold" aria-hidden="true" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="grid w-72 gap-1 p-1.5 [&>button]:justify-start"
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={waiting || !matching}
                    onClick={() => {
                      setOptionsOpen(false);
                      setGridOpen(true);
                    }}
                  >
                    Edit scenes
                  </Button>
                  {sceneTools}
                </PopoverContent>
              </Popover>
            )
          }
          onMenu={setMenu}
          compact
          wrap={focus}
          scenes={state.control.scenes.scenes}
          active={
            state.control.branch_sleep?.active_scene ??
            state.control.stomp_scene ??
            state.control.scene
          }
          canRecallActive={
            !!state.control.stomp_scene &&
            state.control.stomp_scene !== state.control.scene
          }
          fading={!!state.control.scene_transitioning}
          disabled={waiting}
          onSelect={selectScene}
        />
      )}
      {compare &&
        state.control?.scenes &&
        state.control.scenes.scenes.length > 1 && (
          <CompareScenes
            rig={matching}
            key={session}
            scenes={state.control.scenes.scenes}
            active={state.control.scene}
            controls={state.control.controls}
            returnFocus={() => sceneOptions.current}
            close={() => setCompare(false)}
          />
        )}
      {focus ? (
        !!sceneList?.length && (
          <>
            <ActionCards>
              <Morph
                card
                state={state}
                rig={rig}
                disabled={waiting || !matching || !vm.running}
              />
              <ActionCard
                icon={<GridFour />}
                title="Edit scene blocks"
                disabled={waiting || !matching}
                onClick={() => setGridOpen(true)}
              >
                Choose which blocks play in each scene
              </ActionCard>
              {stomps}
            </ActionCards>
            <ToolRow label="Scene tools">{sceneTools}</ToolRow>
          </>
        )
      ) : (
        <Morph
          state={state}
          rig={rig}
          disabled={waiting || !matching || !vm.running}
        />
      )}
      {menu && (
        <SceneMenu
          rig={rig}
          vm={vm}
          sceneId={menu}
          onClose={() => setMenu(null)}
          onDone={setNotice}
        />
      )}
      {notice && (
        <Caption className="my-1" role="status">
          {notice}
        </Caption>
      )}
      {editingScene && (
        <>
          {/* The selected tab names the scene; this line speaks only when
              the mix or a scene update is not saved yet. */}
          {(sceneMixChanged || drafts[editingScene.id]) && (
            <div
              className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-1 py-2"
              aria-label="Current scene"
            >
              <span className="min-w-0 text-sm">
                {sceneMixChanged ? 'Editing scene' : 'Current scene'} ·{' '}
                <strong>{editingScene.name}</strong>
              </span>
              {sceneMixChanged ? (
                <Badge>Modified mix</Badge>
              ) : (
                <Badge>Updated · not saved</Badge>
              )}
            </div>
          )}
          <DockableSheet
            id="scene-settings"
            title={`Scene settings · ${editingScene.name}`}
            description="What this scene recalls: path levels and the settings it keeps."
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            footer={
              <Button variant="outline" onClick={() => setSettingsOpen(false)}>
                Done
              </Button>
            }
          >
            <Caption className="m-0">
              {sceneMixChanged
                ? 'Path levels changed for this scene. Update scene keeps this mix in your edits; Save keeps it in the preset.'
                : 'A scene recalls the path levels shown here.'}{' '}
              Block controls are shared by every scene; use Save to keep those
              whole-preset edits.
            </Caption>
            {!!sceneMix.length && (
              <span
                className="flex min-w-0 flex-wrap gap-1.5"
                aria-label="Scene mix"
              >
                {sceneMix.map((branch) => (
                  <Badge
                    key={branch.name}
                    data-state={branch.value !== 0 ? 'active' : 'muted'}
                  >
                    {branch.name} · {Math.round(branch.value * 100)}%
                  </Badge>
                ))}
              </span>
            )}
            <SceneSettings settings={settings} />
            <NativeSceneSettings settings={nativeSettings} />
            {tooManySettings && (
              <p role="alert">
                Scenes can change at most 32 effect and capture settings
                together.
              </p>
            )}
          </DockableSheet>
          {saveReview && (
            <AdjustmentDialog
              title="Save this preset?"
              onCancel={() => setSaveReview(false)}
            >
              <p>
                The mix you hear differs from {editingScene.name}. Choose what
                the preset keeps. Shared block settings are saved either way.
              </p>
              <div className="grid min-w-0 items-start gap-3 [&>button]:max-w-full [&>button]:justify-self-start">
                <Button
                  onClick={() =>
                    void saveScenes(
                      true,
                      withSettings(editingScene.id),
                      withNativeSettings(editingScene.id),
                    )
                  }
                >
                  Update {editingScene.name} and save
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setSaveReview(false);
                    setNamingScene('');
                  }}
                >
                  Save as new scene…
                </Button>
                <Button
                  variant="outline"
                  disabled={pending === 0}
                  onClick={() => void saveScenes(false)}
                >
                  Save without this mix
                </Button>
                <Button variant="ghost" onClick={() => setSaveReview(false)}>
                  Cancel
                </Button>
              </div>
            </AdjustmentDialog>
          )}
          {namingScene !== null && (
            <AdjustmentDialog
              title="Save as new scene"
              onCancel={() => setNamingScene(null)}
            >
              <form
                className="grid min-w-0 items-start gap-3 [&>button]:max-w-full [&>button]:justify-self-start"
                onSubmit={(event) => {
                  event.preventDefault();
                  const session = state.control?.session;
                  const label = namingScene.trim();
                  if (!session || !label) return;
                  const values = settings.values();
                  const nativeTargets = [
                    ...new Map(
                      [
                        ...(state.control?.scenes?.scenes[0]?.native_bypass ??
                          []),
                        ...Object.values(draftedNativeBypass).flat(),
                      ].map((row) => [nativeBypassKey(row), row]),
                    ).values(),
                  ];
                  const nativeNow = nativeTargets.map((row) => {
                    const live = state.control?.controls.find(
                      (control) =>
                        control.target.kind === 'native' &&
                        control.target.node === row.node &&
                        control.target.parameter ===
                          `block:${row.block}:enabled`,
                    );
                    return live && (live.value === 0 || live.value === 1)
                      ? { ...row, value: live.value === 0 }
                      : undefined;
                  });
                  if (nativeNow.some((row) => row === undefined)) {
                    setNotice(
                      'Current capture block states are unavailable. Your new-scene draft has been kept.',
                    );
                    return;
                  }
                  setSceneUpdates({
                    session,
                    gains: drafts,
                    controls: draftedControls,
                    bypass: draftedBypass,
                    native_controls: draftedNative,
                    native_bypass: draftedNativeBypass,
                    added: [
                      ...addedScenes,
                      {
                        id: `scene-${crypto.randomUUID().slice(0, 8)}`,
                        name: label,
                        gains: editingSceneGains,
                        bypass: state.control?.controls.flatMap((c) =>
                          c.target.kind === 'bypass'
                            ? [{ node: c.target.node, value: c.value === 1 }]
                            : [],
                        ),
                        ...(values.length ? { controls: values } : {}),
                        ...(nativeNow.length
                          ? {
                              native_bypass: nativeNow.filter(
                                (row) => row !== undefined,
                              ),
                            }
                          : {}),
                        ...(nativeSettings.values().length
                          ? { native_controls: nativeSettings.values() }
                          : {}),
                      },
                    ],
                  });
                  settings.reset();
                  setNamingScene(null);
                  nativeSettings.reset();
                }}
              >
                <FormField>
                  <span>Scene name</span>
                  <input
                    className="h-11 w-full rounded-md border border-input bg-card px-3"
                    value={namingScene}
                    maxLength={128}
                    autoFocus
                    onChange={(event) => setNamingScene(event.target.value)}
                  />
                </FormField>
                <Caption>
                  Keeps the mix you hear now as a new scene. {editingScene.name}{' '}
                  stays as it was. Save keeps it in the preset.
                </Caption>
                <ActionRow>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setNamingScene(null)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={!namingScene.trim()}>
                    Add scene
                  </Button>
                </ActionRow>
              </form>
            </AdjustmentDialog>
          )}
          {(pending > 0 || changed) && (
            // One row of small buttons, as the Rig surface keeps its actions:
            // what changed, then the way back, then the ways to keep it.
            <div
              className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 px-1 pb-2"
              aria-label="Scene edits"
            >
              <Caption as="span" role="status" className="m-0 mr-auto text-xs">
                {pending === 0
                  ? 'The mix you hear is not saved in a scene yet.'
                  : pending === 1
                    ? '1 scene updated · not saved yet.'
                    : `${pending} scenes updated · not saved yet.`}
                {addedScenes.length > 0 &&
                  ` New: ${addedScenes.map((scene) => scene.name).join(', ')}.`}
              </Caption>
              {changed && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={waiting}
                  onClick={() => void recallScene(editingScene.id)}
                >
                  Discard changes
                </Button>
              )}
              {pending > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={waiting}
                  onClick={() => {
                    setSceneUpdates(null);
                    void recallScene(editingScene.id);
                  }}
                >
                  Discard scene updates
                </Button>
              )}
              {changed && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={waiting}
                    onClick={() => setNamingScene('')}
                  >
                    Save as new scene…
                  </Button>
                  <Button
                    size="sm"
                    disabled={waiting}
                    onClick={() => {
                      const session = state.control?.session;
                      if (!session || tooManySettings) return;
                      setSceneUpdates({
                        session,
                        gains: {
                          ...drafts,
                          [editingScene.id]: editingSceneGains,
                        },
                        added: addedScenes,
                        controls: withSettings(editingScene.id),
                        bypass: draftedBypass,
                        native_controls: withNativeSettings(editingScene.id),
                        native_bypass: draftedNativeBypass,
                      });
                      settings.reset();
                      nativeSettings.reset();
                    }}
                  >
                    Update scene
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant={changed ? 'outline' : 'default'}
                disabled={waiting}
                onClick={() =>
                  changed ? setSaveReview(true) : void saveScenes(false)
                }
              >
                Save preset
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function FirstScenes({
  disabled,
  onCreate,
}: {
  disabled: boolean;
  onCreate: (names: string[]) => void;
}) {
  const [names, setNames] = useState(['']);
  const valid =
    names.every((n) => n.trim()) &&
    new Set(names.map((n) => n.trim().toLowerCase())).size === names.length;
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !disabled) onCreate(names);
      }}
    >
      <Caption>
        Start with the sound you hear. Then choose which blocks play in each
        scene.
      </Caption>
      <div className="flex flex-wrap gap-2">
        {names.map((name, index) => (
          <FormField key={index}>
            <span>Scene {index + 1} name</span>
            <input
              className="h-11 w-full min-w-0 rounded-md border border-input bg-card px-3"
              disabled={disabled}
              value={name}
              maxLength={128}
              placeholder={index ? 'Solo' : 'Clean'}
              onChange={(event) =>
                setNames(
                  names.map((n, i) => (i === index ? event.target.value : n)),
                )
              }
            />
          </FormField>
        ))}
      </div>
      {!valid && names.every((n) => n.trim()) && (
        <Caption>Give each scene a different name.</Caption>
      )}
      <ActionRow>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() =>
            setNames(names.length === 1 ? [names[0]!, ''] : [names[0]!])
          }
        >
          {names.length === 1 ? 'Add a second scene' : 'Remove second scene'}
        </Button>
        <Button disabled={disabled || !valid} type="submit">
          {names.length === 1 ? 'Create scene' : 'Create scenes'}
        </Button>
      </ActionRow>
    </form>
  );
}
