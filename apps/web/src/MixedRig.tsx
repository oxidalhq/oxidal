// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Activity, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@oxidal/design-system/components/button';
import { Card } from '@oxidal/design-system/components/card';
import {
  ActionRow,
  FormField,
  FormGrid,
} from '@oxidal/design-system/components/form-layout';
import { Caption } from '@oxidal/design-system/components/text';
import { cn } from '@oxidal/design-system/lib/cn';
import { useVerticalRig } from '@oxidal/design-system/lib/use-media';
import { FocusAudioRecovery } from '@oxidal/design-system/patterns/focus-audio-recovery';

import { AdjustmentDialog } from './AdjustmentDialog';
import { protectState, rigAudioCommand, rigAudioState } from './api';
import { BoostControl } from './BoostControl';
import { BUFFER_SIZES } from './bufferTiming';
import { useEpaper } from './components/RouteTree.display';
import { FailureNotice } from './FailureNotice';
import { SaveSoundVersion } from './features/library/SaveSoundVersion';
import { BlockBox } from './features/rig/BlockBox';
import { ControlAdjustDialog } from './features/rig/ControlAdjustDialog';
import { EndpointMeters } from './features/rig/EndpointMeters';
import { LiveBank } from './features/rig/LiveBank';
import { rigBusy } from './features/rig/mixedRigViewModel';
import { NativeLoad } from './features/rig/NativeLoad';
import { PathLevelsDialog } from './features/rig/PathLevelsDialog';
import { usePresetSlot } from './features/rig/PresetSlot';
import { RigChoosers } from './features/rig/RigChoosers';
import { RigHeader } from './features/rig/RigHeader';
import { rigLoadLine, useRigLoad } from './features/rig/rigLoad';
import { RigPresetPanel } from './features/rig/RigPresetPanel';
import { RigWorkspace } from './features/rig/RigWorkspace';
import { SceneEditor } from './features/rig/SceneEditor';
import { StompControls } from './features/rig/StompControls';
import { useHeavyRigNotice } from './features/rig/useHeavyRigNotice';
import { useMixedRigSession } from './features/rig/useMixedRigSession';
import { GuitarPicker } from './GuitarSettings';
import { friendlyError } from './lib/friendlyError';
import { useDelayedFlag } from './lib/useDelayedFlag';
import { MasterLevel } from './MasterLevel';
import { Morph } from './Morph';
import { PerformView } from './PerformView';
import { boostKey, choiceKey } from './presetChoices';
import { RecoveryNotice } from './RecoveryNotice';
import { RigPresetSelector } from './RigPresetSelector';
import { SceneMidi } from './SceneMidi';
import { ScenePads } from './ScenePads';

/**
 * The sounding mixed rig: header, scenes, chain, selected block and dialogs.
 * State and commands live in useMixedRigSession; the view model is pure.
 * @see docs/interface.md
 */
export function MixedRig(props: {
  connected: boolean;
  onPlaying: (name: string | null) => void;
  onPlayingRevision?: (revision: string | null) => void;
  onPresent: (present: boolean) => void;
  otherPlaying: boolean;
  focus?: boolean;
  onLayoutChange?: (layout: 'classic' | 'focus') => void;
  onAudioSetup?: () => void;
}) {
  const rig = useMixedRigSession(props);
  const phone = useVerticalRig();
  const epaper = useEpaper();
  const [tools, setTools] = useState(false);
  const focusStage = !!props.focus && !epaper;
  // The dock's Set list tool, while it is open.
  const presetSlot = usePresetSlot();
  const requestEmptyPreset = useRef<() => void>(null);
  const vm = rig.view;
  const copyName = useRef<HTMLInputElement>(null);
  // A refusal because Protect was on goes once Protect is turned off.
  const protectRefusal = /Protect is on/.test(rig.error);
  const clearError = rig.setError;
  useEffect(() => {
    if (!protectRefusal) return;
    let alive = true;
    const timer = window.setInterval(() => {
      void protectState()
        .then((state) => {
          if (alive && !state.on) clearError('');
        })
        .catch(() => undefined);
    }, 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [protectRefusal, clearError]);
  // The pointer says a change is being applied or a preset is starting; every
  // click still works. Touch and e-paper have no pointer: the bar's "Applying
  // the change…" and aria-busy say the same.
  // What the open rig asks of this device, in one line, when it is heavy.
  const heavy = useRigLoad(
    rig.matching,
    vm?.state.configured?.stream?.output?.period_frames,
  );
  const heavyAdvice = heavy ? rigLoadLine(heavy) : null;
  useHeavyRigNotice(rig, epaper, props.onAudioSetup);
  const busyPointer = useDelayedFlag(
    !!rig.editing ||
      !!vm?.performSwitching ||
      vm?.state.phase === 'starting' ||
      vm?.state.phase === 'stopping',
  );
  if (!vm) return null;
  const waiting = rigBusy(vm, rig);
  const {
    accept,
    alive,
    busy,
    choose,
    clearEdit,
    command,
    copyOnEdit,
    edit,
    editFailure,
    editing,
    error,
    generation: generationRef,
    matching,
    name,
    performing,
    readError,
    recallScene,
    revision,
    saveCopy,
    saveOpening,
    sending: sendingRef,
    setBusy,
    setError,
    setName,
    setPerforming,
    setSaveOpening,
    switchTile,
  } = rig;
  const {
    changed,
    currentSave,
    disabled,
    draftCount,
    modelChange,
    modelPending,
    nativeLoad,
    performSwitching,
    running,
    saveStale,
    soundingScene,
    stageLanes,
    chainBlocks,
    state,
  } = vm;
  const canSaveCopy =
    !disabled &&
    !!matching &&
    !edit &&
    !state.save?.running &&
    !!name.trim() &&
    !saveStale;
  // After a save, the rig plays on from the version it started with, and the
  // next save goes over the newer one.
  const latest =
    state.save?.replaces &&
    state.save.saved_revision &&
    state.save.source_session === state.control?.session
      ? state.save.saved_revision
      : rig.revision;
  const bank = running && (
    <LiveBank
      key={performing ? 'perform' : 'edit'}
      perform={performing}
      state={state}
      disabled={waiting || !!edit || !!readError}
      onRefresh={accept}
    />
  );
  const gig = focusStage && performing && !tools && running;
  const stage = gig
    ? createPortal(
        <div
          data-gig-stage=""
          className="fixed inset-0 z-[15] overflow-auto overscroll-contain bg-background"
        >
          <LiveBank
            perform
            state={state}
            disabled={
              waiting ||
              !!edit ||
              !!readError ||
              performSwitching ||
              rig.awaitingControl ||
              !props.connected
            }
            onRefresh={accept}
            gig={{
              connected: props.connected && !rig.readOffline,
              error: error || readError || '',
              name: rig.displayName ?? matching?.manifest.name,
              document: matching,
              onScene: (id) => void recallScene(id),
              onRig: () => setPerforming(false),
              onTools: () => setTools(true),
            }}
          />
        </div>,
        document.body,
      )
    : performing &&
      (running || performSwitching) && (
        <>
          <PerformView
            focus={focusStage}
            onGig={focusStage ? () => setTools(false) : undefined}
            bank={bank}
            now={{
              session: state.session,
              playing: running,
              name: rig.displayName ?? matching?.manifest.name,
              modified: !!changed || draftCount > 0,
              scene: state.control?.scenes?.scenes.find(
                (scene) =>
                  scene.id ===
                  (state.control?.stomp_scene ?? state.control?.scene),
              )?.name,
            }}
            switchPreset={
              running && matching && state.control
                ? {
                    kind: 'rig',
                    id: state.control.source_revision,
                    session: state.control.session,
                    midi: state.control.midi,
                    targets: state.control.controls.flatMap((c) => {
                      const t = c.target;
                      if (t.kind !== 'lv2' || !c.toggle) return [];
                      const instance =
                        matching.manifest.oxidal?.graph.nodes.find(
                          (node) => node.id === t.node,
                        )?.instance;
                      const uri = matching.manifest.oxidal?.lv2?.find(
                        (b) => b.id === instance,
                      )?.pluginUri;
                      if (!(
                        uri &&
                        ((/^urn:oxidal:plugin:bloom#(mono|stereo)$/.test(uri) &&
                          t.symbol === 'freeze') ||
                          (/^urn:oxidal:plugin:echo#(mono|stereo)$/.test(uri) &&
                            t.symbol === 'hold'))
                      ))
                        return [];
                      return [
                        {
                          node: t.node,
                          symbol: t.symbol,
                          label:
                            stageLanes
                              .flatMap((l) => l.blocks)
                              .find((b) => b.id === t.node)?.label ?? t.node,
                          on: c.value >= 0.5,
                        },
                      ];
                    }),
                  }
                : undefined
            }
            lanes={stageLanes}
            disabled={waiting || performSwitching}
            switching={performSwitching || (focusStage && rig.awaitingControl)}
            onToggle={switchTile}
            onEdit={() => {
              setTools(false);
              setPerforming(false);
            }}
            sceneControls={
              state.control?.scenes
                ? {
                    scenes: state.control.scenes.scenes,
                    active:
                      state.control.stomp_scene ?? state.control.scene ?? null,
                    onSelect: (scene) => void recallScene(scene),
                  }
                : undefined
            }
            scenes={
              !!state.control?.scenes?.scenes.length && (
                <>
                  <Morph
                    state={state}
                    rig={rig}
                    disabled={waiting || performSwitching}
                  />
                  <ScenePads
                    scenes={state.control.scenes.scenes}
                    active={state.control.stomp_scene ?? state.control.scene}
                    canRecallActive={
                      !!state.control.stomp_scene &&
                      state.control.stomp_scene !== state.control.scene
                    }
                    fading={!!state.control.scene_transitioning}
                    disabled={waiting}
                    onSelect={(scene) => void recallScene(scene)}
                    // As C2 Perform: each card says the pedals it switches
                    // and the MIDI it answers to (this preset's bindings).
                    fill
                    details={(scene) => {
                      const binding = state.configured?.midi?.bindings.find(
                        (b) => b.scene === scene.id,
                      );
                      // The whole chain, not only the sounding scene's path:
                      // a scene on another path still lists its pedals. A
                      // hold switch's live state counts as the block's own.
                      const live = stageLanes.flatMap((l) => l.blocks);
                      const blocks = chainBlocks.map(
                        (b) => live.find((x) => x.id === b.id) ?? b,
                      );
                      return {
                        midi:
                          binding?.controller != null
                            ? `CC ${binding.controller}`
                            : binding?.program != null
                              ? `Program ${binding.program + 1}`
                              : undefined,
                        // Every block in the chain, as C2 lists them: on or
                        // off as the scene sets it, otherwise as it is now.
                        pedals: blocks.map((block) => {
                          const set = state.control?.scenes?.scenes
                            .find((s) => s.id === scene.id)
                            ?.bypass?.find((b) => b.node === block.id);
                          return {
                            id: block.id,
                            label: block.label,
                            on: set ? !set.value : block.on,
                            kind: block.kind,
                            face: block.face,
                          };
                        }),
                      };
                    }}
                  />
                  <StompControls rig={rig} vm={vm} stage />
                </>
              )
            }
            selector={
              <RigPresetSelector
                phase={state.phase}
                current={{
                  key: revision
                    ? choiceKey({
                        kind: 'scenes',
                        revision,
                      })
                    : '',
                  name: rig.displayName ?? matching?.manifest.name,
                  modified: !!changed || draftCount > 0,
                }}
                disabled={waiting || !!copyOnEdit}
                pads
                all
                onSelect={(choice) => void choose(choice)}
              />
            }
            identity={
              <RigPresetSelector
                heading
                phase={state.phase}
                current={{
                  key: revision ? choiceKey({ kind: 'scenes', revision }) : '',
                  name: rig.displayName ?? matching?.manifest.name,
                  modified: !!changed || draftCount > 0,
                }}
                disabled={waiting || !!copyOnEdit}
                onSelect={(choice) => void choose(choice)}
              />
            }
          />
          {error && <p role="alert">{error}</p>}
          {focusStage && readError && <p role="alert">{readError}</p>}
          {/* Perform keeps the set list in the dock, with the same checks. */}
          {presetSlot &&
            createPortal(
              <RigPresetPanel
                playingKey={
                  revision ? choiceKey({ kind: 'scenes', revision }) : ''
                }
                disabled={waiting || !!copyOnEdit}
                onSelect={(choice) => void choose(choice)}
              />,
              presetSlot,
            )}
        </>
      );
  if (stage && !focusStage) return stage;
  // Focus shows a lost connection on the map without moving the chain.
  const editorError =
    error ||
    (props.focus && rig.readOffline ? '' : readError) ||
    (state.phase === 'failed' ? null : state.error);
  const editor = (
    <>
      {/* The Rig fills the screen under the capsule: the chain, its bar and
          the panel share it, and the panel scrolls on its own. */}
      <div
        className={`flex h-[calc(100dvh-4rem-var(--safe-top)-var(--app-bottom-height,0px)-var(--spacing-page))] ${focusStage ? 'min-h-0' : 'min-h-[30rem]'}`}
      >
        <Card
          className={cn(
            'rig-editor flex min-h-0 min-w-0 flex-1 flex-col gap-3 border-0 bg-transparent p-0 shadow-none',
            // Focus keeps the map and its panels in place while a preset loads.
            !focusStage &&
              'data-loading:[&>:not([data-slot=rig-heading]):not([data-rig-switching])]:hidden',
          )}
          aria-label="Sounding mixed rig"
          data-loading={performSwitching || undefined}
          data-busy={busyPointer || undefined}
          aria-busy={busyPointer || undefined}
        >
          {!stage && (
            <RigHeader
              rig={rig}
              vm={vm}
              focus={props.focus}
              onLayoutChange={props.onLayoutChange}
              requestEmptyPreset={requestEmptyPreset}
            />
          )}
          <RecoveryNotice message={state.recovery_error} />
          {state.phase === 'failed' &&
            (focusStage ? (
              <FocusAudioRecovery
                error={state.error}
                advice={heavyAdvice}
                busy={busy}
                onAudioSetup={props.onAudioSetup}
                onRetry={() => void command({ kind: 'restart' })}
              />
            ) : (
              <AudioFailureRecovery
                error={state.error}
                frames={state.configured?.stream.output.period_frames}
                full={nativeLoad.full}
                advice={heavyAdvice}
                busy={busy}
                onAudioSetup={props.onAudioSetup}
                onRetry={() => void command({ kind: 'restart' })}
              />
            ))}
          {editorError && (
            <p
              role="alert"
              className="mb-4 min-w-0 rounded-lg border border-destructive px-3 py-2.5 wrap-anywhere text-destructive"
            >
              {editorError}
            </p>
          )}
          <FailureNotice
            failure={editFailure}
            busy={editing}
            onRefresh={() => {
              clearEdit();
              void rigAudioState().then(accept, () => {});
            }}
          />
          <RigWorkspace
            scenes={
              props.focus ? (
                <div className="grid min-w-0 gap-3">
                  <SceneEditor
                    key={rig.copyOnEdit?.source ?? rig.matching?.manifest.id}
                    rig={rig}
                    vm={vm}
                    focus
                    stomps={<StompControls rig={rig} vm={vm} card />}
                  />
                  {/* Other rigs come after this rig's own scenes. */}
                  {!stage && bank}
                </div>
              ) : (
                <>
                  <div className="min-w-0">
                    {!stage && bank}
                    <SceneEditor key="classic" rig={rig} vm={vm} />
                  </div>
                  {/* Stomp switches follow the scenes, before the block, as
                    Storybook's Rig orders them. */}
                  <div className="contents">
                    <StompControls rig={rig} vm={vm} />
                  </div>
                </>
              )
            }
            rig={rig}
            vm={vm}
            focus={props.focus}
            onClassic={() => props.onLayoutChange?.('classic')}
            onEmptyPreset={
              !stage ? () => requestEmptyPreset.current?.() : undefined
            }
          >
            {({ focusTab }) => (
              <div className="rig-dock grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3">
                <RigChoosers rig={rig} vm={vm} />
                {/* The same block box on every screen, in the panel under the
                chain bar (a phone too, as C2 draws it). Routing opens from
                its ⋯ button. */}
                <section
                  hidden={!!focusTab && focusTab !== 'block'}
                  aria-label="Block controls"
                  className="min-w-0"
                >
                  <BlockBox rig={rig} vm={vm} focus={!!focusTab} />
                </section>
                <ControlAdjustDialog rig={rig} vm={vm} />
                {focusTab === 'input' && (
                  <section aria-label="Input" className="grid gap-3 p-2">
                    <EndpointMeters side="input" />
                    <GuitarPicker />
                  </section>
                )}
                {/* The output level sits below the block box on a phone;
                wider screens have it under the OUT meter, with the guitar
                under IN. */}
                <section
                  hidden={!!focusTab && focusTab !== 'output'}
                  aria-label="Output"
                  className="grid gap-1 px-1 empty:hidden"
                >
                  {(phone || focusTab === 'output') && (
                    <div className="grid max-w-3xl gap-3">
                      {focusTab === 'output' && (
                        <EndpointMeters side="output" />
                      )}
                      <MasterLevel
                        extra={
                          <>
                            <GuitarPicker />
                            {matching && (
                              <BoostControl
                                targets={[
                                  {
                                    key: boostKey.scenes(matching.manifest.id),
                                    label: matching.manifest.name,
                                  },
                                  ...(soundingScene
                                    ? [
                                        {
                                          key: boostKey.scene(
                                            matching.manifest.id,
                                            soundingScene.id,
                                          ),
                                          label: `Scene · ${soundingScene.name}`,
                                        },
                                      ]
                                    : []),
                                ]}
                              />
                            )}
                          </>
                        }
                      />
                    </div>
                  )}
                </section>
                {modelPending && (
                  <div
                    className="flex flex-wrap items-center gap-2"
                    role="status"
                  >
                    <span>
                      {modelChange!.progress.phase === 'applying'
                        ? 'Applying model…'
                        : 'Preparing model…'}
                    </span>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={async () => {
                        generationRef.current++;
                        sendingRef.current = true;
                        setBusy(true);
                        try {
                          const fresh = await rigAudioState();
                          if (
                            fresh.control?.session !== state.control?.session ||
                            fresh.control?.model_change?.node !==
                              modelChange!.node ||
                            fresh.control?.model_change?.progress.request !==
                              modelChange!.progress.request
                          )
                            throw new Error(
                              'Model selection changed. Review it before cancelling.',
                            );
                          accept(
                            await rigAudioCommand(fresh, {
                              kind: 'model',
                              command: {
                                session: fresh.control.session,
                                expected_revision: fresh.control.revision,
                                node: modelChange!.node,
                                operation: { kind: 'cancel' },
                              },
                            }),
                          );
                        } catch (cause) {
                          if (alive.current)
                            setError(friendlyError(cause, 'update the rig'));
                        } finally {
                          sendingRef.current = false;
                          if (alive.current) setBusy(false);
                        }
                      }}
                    >
                      Cancel model
                    </Button>
                  </div>
                )}
                {modelChange?.progress.error && (
                  <p
                    role="alert"
                    className="mb-4 min-w-0 rounded-lg border border-destructive px-3 py-2.5 wrap-anywhere text-destructive"
                  >
                    {modelChange!.progress.error}
                  </p>
                )}
                {phone && (!focusTab || focusTab === 'block') && (
                  <NativeLoad load={nativeLoad} />
                )}
                <SceneMidi
                  trigger={false}
                  state={state}
                  disabled={waiting}
                  onCommand={async (action) => {
                    await command(action);
                  }}
                />
                <PathLevelsDialog rig={rig} vm={vm} />
                {saveOpening && (
                  <AdjustmentDialog
                    title={copyOnEdit ? 'Save a copy' : 'Save copy'}
                    onCancel={() => {
                      if (!busy) setSaveOpening(null);
                    }}
                    // Start in the name, ready to type or press Enter.
                    initialFocus={() => copyName.current}
                  >
                    <Caption>
                      {copyOnEdit
                        ? 'Save the edited sound in Mine.'
                        : 'Keep this sound for offline use.'}
                    </Caption>
                    <FormGrid>
                      <FormField>
                        Preset name
                        <input
                          // Typing replaces the old name.
                          onFocus={(event) => event.currentTarget.select()}
                          ref={copyName}
                          disabled={busy}
                          value={name}
                          maxLength={copyOnEdit ? 120 : 128}
                          onChange={(e) => setName(e.target.value)}
                          // Enter saves, as the button beside it would.
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Enter' &&
                              !e.nativeEvent.isComposing &&
                              canSaveCopy
                            ) {
                              e.preventDefault();
                              void saveCopy();
                            }
                          }}
                        />
                      </FormField>
                      <Button
                        disabled={!canSaveCopy}
                        onClick={() => void saveCopy()}
                      >
                        {busy ? 'Saving…' : copyOnEdit ? 'Save a copy' : 'Save'}
                      </Button>
                    </FormGrid>
                    {!copyOnEdit && rig.sourceOrigin === 'mine' && latest && (
                      <SaveSoundVersion
                        key={latest}
                        kind="rig"
                        source={latest}
                        name={name}
                        disabled={
                          disabled ||
                          !matching ||
                          !!edit ||
                          busy ||
                          !!state.save?.running ||
                          saveStale
                        }
                        onSave={saveCopy}
                      />
                    )}
                    {saveStale && (
                      <p role="status">
                        The rig changed. Close and reopen Save copy.
                      </p>
                    )}
                    {error && <p role="alert">{error}</p>}
                  </AdjustmentDialog>
                )}
                {currentSave?.error && <p role="alert">{currentSave.error}</p>}
                {currentSave?.saved_revision && (
                  <p role="status">
                    {currentSave.replaces || !name
                      ? 'Saved in Mine.'
                      : `Saved as “${name}” in Mine and the set list. “${rig.displayName ?? matching?.manifest.name}” is still playing.`}
                    {changed && ' Newer changes are not saved yet.'}
                  </p>
                )}
              </div>
            )}
          </RigWorkspace>
        </Card>
      </div>
    </>
  );
  if (!focusStage) return editor;
  // Keep the camera and pinned panels. Suspend the editor's shortcuts and
  // subscriptions while the Stage controls own the screen.
  return (
    <>
      <Activity mode={stage ? 'hidden' : 'visible'}>{editor}</Activity>
      {stage}
    </>
  );
}

function AudioFailureRecovery({
  error,
  frames,
  full,
  advice,
  busy,
  onAudioSetup,
  onRetry,
}: {
  error?: string | null;
  frames?: number;
  full: number;
  advice?: string | null;
  busy: boolean;
  onAudioSetup?: () => void;
  onRetry: () => void;
}) {
  const recommended = frames
    ? BUFFER_SIZES.find((value) => value >= frames * 2)
    : undefined;
  return (
    <Card
      className="border-warning bg-warning/5 grid gap-2 p-3 shadow-none"
      role="status"
      aria-label="Audio recovery"
    >
      <strong>Audio stopped; the rig is still open</strong>
      {error && <p className="wrap-anywhere">{error}</p>}
      <ul className="ml-5 list-disc text-sm">
        {full > 0 && (
          <li>
            This rig has {full} Full NAM {full === 1 ? 'capture' : 'captures'}.
            Try Lite processing for a lower DSP load.
          </li>
        )}
        <li>
          {frames
            ? `Increase the audio buffer from ${frames} to ${recommended ?? 'a larger value'} frames${recommended ? ' or higher' : ''}.`
            : 'Increase the audio buffer before retrying.'}
        </li>
        {advice && <li>{advice}</li>}
      </ul>
      <ActionRow>
        {onAudioSetup && (
          <Button variant="outline" onClick={onAudioSetup}>
            Audio settings
          </Button>
        )}
        <Button disabled={busy} onClick={onRetry}>
          Retry audio
        </Button>
      </ActionRow>
    </Card>
  );
}
