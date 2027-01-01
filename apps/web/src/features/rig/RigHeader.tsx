// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowsClockwise,
  DotsThree,
  FloppyDisk,
  Play,
} from '@phosphor-icons/react';
import { type Ref, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@oxidal/design-system/components/button';
import { ActionRow } from '@oxidal/design-system/components/form-layout';
import { Caption } from '@oxidal/design-system/components/text';
import { useMedia } from '@oxidal/design-system/lib/use-media';
import { BankProgressLine } from '@oxidal/design-system/patterns/bank-progress';
import { BarSlotContext } from '@oxidal/design-system/patterns/dock-context';
import { FocusLoading } from '@oxidal/design-system/patterns/focus-loading';
import { RigHeading } from '@oxidal/design-system/patterns/rig-heading';
import { PerformButton } from '@oxidal/design-system/patterns/rig-top-bar';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import { setPresetChooser } from '../../commandStore';
import { useBankProgress } from '../../lib/bankLoadingFeed';
import { WAITING_FOR_DEVICE } from '../../lib/deviceWait';
import { requestMidiAssignments } from '../../midiNavigation';
import { choiceKey } from '../../presetChoices';
import { RigPresetSelector } from '../../RigPresetSelector';
import { requestScreen } from '../../screenNavigation';
import { TunerButton } from '../../TunerButton';
import { ProtectedIndicator, StageControls } from '../stage/StageControls';
import { rigBusy, rigLocked } from './mixedRigViewModel';
import { usePresetSlot } from './PresetSlot';
import { RigHeaderDuplicate } from './RigHeaderDuplicate';
import { historyShortcut } from './rigHistory';
import { RigPresetPanel } from './RigPresetPanel';
import { type Leaving, setUnsavedGuard } from './unsavedGuard';
import type { RigViewProps } from './useMixedRigSession';
import { useRigChanges } from './useRigChanges';

/**
 * Rig header: preset selector, Perform, Tuner, preset actions and switching prompts.
 * Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z step through this session's edits, except
 * while typing in a text field.
 * @see docs/interface.md
 */
export function RigHeader({
  rig,
  vm,
  focus,
  onLayoutChange,
  requestEmptyPreset,
}: RigViewProps & {
  focus?: boolean;
  requestEmptyPreset?: Ref<() => void>;
  onLayoutChange?: (layout: 'classic' | 'focus') => void;
}) {
  const waiting = rigBusy(vm, rig);
  const { setStepping, stepHistory, stepping } = rig;
  const drafts = vm.draftCount;
  const edits = useRigChanges({ rig, vm });
  const loading = useBankProgress(vm.state);
  // A failure belongs on the cover only while its active preset starts alone,
  // not while the player moves on to another preset.
  const bankCover =
    loading?.state === 'preparing' ||
    (loading?.state === 'failed' && vm.state.phase === 'starting')
      ? {
          progress: loading,
          onOpen: () => requestScreen({ screen: 'gapless' }),
        }
      : undefined;
  const scenes = vm.state.control?.scenes;
  const sceneChanged =
    !!vm.soundingScene &&
    vm.soundingScene.id !== (scenes?.initial_scene ?? scenes?.scenes[0]?.id);
  // Scene updates belong to this version; Save or discard them first.
  const historyBlocked = waiting || !rig.connected || drafts > 0;
  const canUndo = rig.canUndo && !historyBlocked;
  const canRedo = rig.canRedo && !historyBlocked;
  const shortcut = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    shortcut.current = (event) => {
      const which = historyShortcut(event);
      if (!which) return;
      const step = which === 'undo' ? -1 : 1;
      if (!(step < 0 ? canUndo : canRedo)) return;
      event.preventDefault();
      void stepHistory(step);
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => shortcut.current(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const {
    actionsOpen,
    busy,
    choose,
    command,
    connected,
    copyOnEdit,
    discardOpening,
    discarding,
    edit,
    eqBusy,
    matching,
    openSave,
    picker,
    resolveMixedCopy,
    revision,
    setActionsOpen,
    setDiscarding,
    setDiscardOpening,
    setPerforming,
    setUnsaved,
    switching,
    unsaved,
  } = rig;
  const { changed, disabled, draftCount, performSwitching, running, state } =
    vm;
  // The dock's Set list tool, while it is open.
  const presetSlot = usePresetSlot();
  // The one search plays a preset through this screen, with its unsaved-edit checks.
  const chooseLatest = useRef(choose);
  useEffect(() => {
    chooseLatest.current = choose;
  });
  useEffect(() => {
    setPresetChooser((c) => {
      void chooseLatest.current(c);
    });
    return () => setPresetChooser(null);
  }, []);
  // The Library plays presets too: it asks here before replacing unsaved edits.
  const [leaving, setLeaving] = useState<{
    name: string;
    answer: (leaving: Leaving) => void;
  } | null>(null);
  // Another saved scene of the same preset is not an edit: nothing is lost.
  const sceneOnly =
    !copyOnEdit && !drafts && !!vm.state.control?.matches_saved_scene;
  const hasEdits = useRef(false);
  useEffect(() => {
    // An edit kept with another scene is not heard now, but would be lost.
    hasEdits.current = !!drafts || (!sceneOnly && (!!changed || !!copyOnEdit));
  });
  useEffect(() => {
    setUnsavedGuard((name) =>
      hasEdits.current
        ? new Promise<Leaving>((answer) => setLeaving({ name, answer }))
        : Promise.resolve('nothing to lose'),
    );
    return () => setUnsavedGuard(null);
  }, []);
  const leave = (go: boolean) => {
    leaving?.answer(go ? 'discard' : 'stay');
    setLeaving(null);
  };
  // A slow document must not trap the player on this preset. The session
  // still checks for unsaved edits before accepting another choice.
  const canChooseWithoutEditor =
    (state.phase === 'stopped' ||
      (running &&
        !matching &&
        !rig.awaitingControl &&
        !vm.measuring &&
        !vm.modelPending)) &&
    !!state.configured &&
    !state.waiting_for_device &&
    connected &&
    !busy &&
    !eqBusy &&
    !rig.readError &&
    !rigLocked(rig) &&
    !switching;
  // With the floating capsule, Perform sits beside the preset in the capsule.
  const inCapsule = !!useContext(BarSlotContext)?.capsule;
  const phone = useMedia('(max-width: 47.99rem)');
  // The shared Perform button, as Storybook's capsule draws it: the
  // capsule's height, only its sign on a phone.
  const performButton = (
    <PerformButton
      size={inCapsule ? 'xs' : 'sm'}
      variant={focus ? 'ghost' : 'default'}
      compact={phone}
      label={focus ? 'Gig Mode' : 'Perform view'}
      caption={focus ? 'Gig Mode' : undefined}
      disabled={waiting}
      onPerform={() => setPerforming(true)}
    />
  );
  return (
    <>
      <RigHeading
        playing={running}
        identity={
          <RigPresetSelector
            heading
            focus={focus}
            requestEmptyPreset={requestEmptyPreset}
            phase={rig.awaitingControl ? 'starting' : state.phase}
            current={{
              key: revision
                ? choiceKey({
                    kind: 'scenes',
                    revision,
                  })
                : '',
              name: rig.displayName ?? matching?.manifest.name,
              modified: !!changed || !!copyOnEdit || !!drafts,
              sceneOnly,
              reason: drafts
                ? 'Scene updates'
                : copyOnEdit
                  ? 'Working copy'
                  : sceneChanged
                    ? 'Scene changed'
                    : edits.length
                      ? `${edits.length} ${edits.length === 1 ? 'change' : 'changes'}`
                      : undefined,
              listedKey:
                copyOnEdit && copyOnEdit.copy === revision
                  ? choiceKey({ kind: 'scenes', revision: copyOnEdit.source })
                  : undefined,
            }}
            disabled={waiting && !canChooseWithoutEditor}
            onSelect={(choice, discardEdits) =>
              void choose(choice, discardEdits)
            }
          />
        }
        primary={
          inCapsule ? (
            <>
              {performButton}
              {focus && <ProtectedIndicator connected={connected} />}
            </>
          ) : undefined
        }
      >
        {/* With the floating capsule, Mute is in the capsule and Protect in its ☰ menu. */}
        {!inCapsule && <StageControls connected={connected} compact grouped />}
        {/* Save is on the chain bar; Save a copy stays in More. */}
        {!inCapsule && performButton}
        <div role="group" aria-label="Rig tools" className="flex items-center">
          {!focus && <TunerButton disabled={!running} compact />}
          <Button
            variant="ghost"
            size={focus && !phone ? 'icon' : 'sm'}
            aria-label="More preset actions"
            aria-haspopup="dialog"
            title="More preset actions"
            disabled={waiting}
            onClick={() => setActionsOpen(true)}
          >
            {focus ? phone ? 'Preset' : <DotsThree /> : 'More'}
          </Button>
          {actionsOpen && (
            <AdjustmentDialog
              title="Preset actions"
              onCancel={() => setActionsOpen(false)}
            >
              {/* On a phone the dialog covers the preset's name. */}
              <p className="m-0 truncate font-medium">
                {rig.displayName ?? matching?.manifest.name}
              </p>
              <div className="grid divide-y divide-border [&>button]:h-auto [&>button]:justify-start [&>button]:rounded-none [&>button]:py-2.5 [&>button]:text-left [&>button]:whitespace-normal">
                {onLayoutChange && (
                  <Button
                    variant="ghost"
                    disabled={waiting || !!edit || !!picker}
                    onClick={() => {
                      setActionsOpen(false);
                      onLayoutChange(focus ? 'classic' : 'focus');
                    }}
                  >
                    {focus ? 'Use Classic layout' : 'Use Focus layout'}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  type="button"
                  title={
                    draftCount
                      ? 'Save or discard your scene updates first'
                      : undefined
                  }
                  disabled={
                    disabled ||
                    !matching ||
                    !!edit ||
                    !!picker ||
                    !!state.save?.running ||
                    draftCount > 0
                  }
                  onClick={() => {
                    setActionsOpen(false);
                    openSave(state);
                  }}
                >
                  <FloppyDisk aria-hidden="true" />
                  <span className="grid gap-0.5">
                    Save a copy…
                    <Caption as="span" className="font-normal">
                      {copyOnEdit
                        ? 'Keep the edited sound in Mine'
                        : 'Keep this sound under a name'}
                    </Caption>
                  </span>
                </Button>
                <RigHeaderDuplicate
                  entry={revision ? { kind: 'rig', id: revision } : null}
                  connected={connected}
                  disabled={waiting}
                  changed={!!changed}
                />
                {state.device_owned && (
                  <Button
                    variant="ghost"
                    type="button"
                    aria-label={
                      state.phase === 'starting'
                        ? 'Cancel loading'
                        : 'Stop audio'
                    }
                    disabled={
                      !connected || busy || eqBusy || !!edit || !!picker
                    }
                    onClick={() => {
                      setActionsOpen(false);
                      void command({ kind: 'stop' });
                    }}
                  >
                    <span className="grid gap-0.5">
                      {state.phase === 'starting'
                        ? 'Cancel loading'
                        : 'Stop audio'}
                      <Caption as="span" className="font-normal">
                        Silence the device; Resume starts it again
                      </Caption>
                    </span>
                  </Button>
                )}
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => {
                    setActionsOpen(false);
                    requestMidiAssignments();
                  }}
                >
                  <span className="grid gap-0.5">
                    MIDI assignments…
                    <Caption as="span" className="font-normal">
                      Assign this preset&apos;s scenes, switches and controls
                    </Caption>
                  </span>
                </Button>
              </div>
            </AdjustmentDialog>
          )}
          {state.device_owned && state.phase === 'starting' && (
            <Button
              variant="ghost"
              size="sm"
              title="Cancel loading"
              aria-label="Cancel loading"
              disabled={!connected || busy || eqBusy || !!edit || !!picker}
              onClick={() => void command({ kind: 'stop' })}
            >
              Cancel
            </Button>
          )}
          {!state.device_owned && !performSwitching && (
            <Button
              aria-label="Resume audio"
              disabled={!connected || busy}
              onClick={() => void command({ kind: 'restart' })}
            >
              <Play aria-hidden="true" />
              <span>Resume</span>
            </Button>
          )}
        </div>
      </RigHeading>
      {presetSlot &&
        createPortal(
          <RigPresetPanel
            playingKey={revision ? choiceKey({ kind: 'scenes', revision }) : ''}
            disabled={waiting && !canChooseWithoutEditor}
            onSelect={(choice) => void choose(choice)}
          />,
          presetSlot,
        )}
      {performSwitching &&
        (focus ? (
          <FocusLoading
            label={
              rig.requestedPreset
                ? `Changing to ${rig.requestedPreset.name}…`
                : 'Preparing preset…'
            }
            detail="Waiting for the audio engine…"
            bank={bankCover}
          />
        ) : (
          <div
            data-rig-switching
            className="grid min-h-48 place-content-center gap-3 rounded-md border border-border bg-card p-6 text-sm"
          >
            <div
              className="flex items-center justify-center gap-3 text-base [&_small]:text-muted-foreground [&>span]:grid [&>span]:gap-0.5 [&>svg]:size-6 motion-safe:[&>svg]:animate-spin [[data-display=epaper]_&>svg]:animate-none"
              role="status"
              aria-live="polite"
            >
              <ArrowsClockwise aria-hidden="true" />
              <span>
                <strong>
                  {rig.requestedPreset
                    ? `Changing to ${rig.requestedPreset.name}…`
                    : 'Preparing preset…'}
                </strong>
                <small>Waiting for the audio engine…</small>
              </span>
            </div>
            {bankCover && (
              <BankProgressLine
                progress={bankCover.progress}
                onOpenBank={bankCover.onOpen}
              />
            )}
          </div>
        ))}
      {rig.documentError && !performSwitching && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 wrap-anywhere">
            {rig.documentError}
          </span>
          <Button
            variant="outline"
            disabled={!connected || !!rig.readError}
            onClick={rig.retryDocument}
          >
            Retry signal path
          </Button>
        </div>
      )}
      {!focus && !performSwitching && rig.awaitingControl && (
        <Caption role="status">Waiting for preset confirmation…</Caption>
      )}
      {!focus &&
        !performSwitching &&
        running &&
        connected &&
        !rig.readError &&
        !rig.awaitingControl &&
        !rig.matching &&
        !rig.documentError &&
        !rig.editing && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 text-sm text-muted-foreground"
          >
            <ArrowsClockwise
              aria-hidden="true"
              className="motion-safe:animate-spin [[data-display=epaper]_&]:animate-none"
            />
            Audio running · Loading signal path…
          </div>
        )}
      {copyOnEdit && (
        <span className="sr-only" role="status">
          Unsaved changes to {copyOnEdit.sourceName}. Use Save to keep a copy in
          Mine, or{' '}
          {focus
            ? 'Preset changes in the controls'
            : 'Changes on the chain bar'}{' '}
          to discard it.
        </span>
      )}
      {unsaved && (
        <AdjustmentDialog
          title="Keep your edits?"
          onCancel={() => setUnsaved(null)}
        >
          <p>
            This changes the preset&apos;s effects by building a new version of
            it. Edits you made to the blocks inside its TONE3000 chains and have
            not saved are not carried over. Save a copy first to keep them.
          </p>
          <ActionRow>
            <Button variant="outline" onClick={() => setUnsaved(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                const run = unsaved;
                setUnsaved(null);
                void run();
              }}
            >
              Continue
            </Button>
          </ActionRow>
        </AdjustmentDialog>
      )}
      {stepping && (
        <AdjustmentDialog
          title={stepping < 0 ? 'Undo the last change?' : 'Redo the change?'}
          onCancel={() => setStepping(null)}
        >
          <p>
            {rig.displayName ?? matching?.manifest.name ?? 'This preset'} has
            changes that are not saved. {stepping < 0 ? 'Undo' : 'Redo'} plays
            the preset as it was{' '}
            {stepping < 0 ? 'before your last edit' : 'after that edit'}, so
            those changes are not kept. Save a copy first to keep them.
          </p>
          <ActionRow>
            <Button variant="outline" onClick={() => setStepping(null)}>
              Cancel
            </Button>
            <Button onClick={() => void stepHistory(stepping, true)}>
              {stepping < 0 ? 'Undo' : 'Redo'}
            </Button>
          </ActionRow>
        </AdjustmentDialog>
      )}
      {discardOpening && (
        <AdjustmentDialog
          title={copyOnEdit ? 'Discard changes?' : 'Discard live edits?'}
          onCancel={() => setDiscardOpening(null)}
        >
          <p>
            Reload the saved version of{' '}
            {copyOnEdit?.sourceName ??
              rig.displayName ??
              matching?.manifest.name ??
              'this preset'}
            . Audio will restart and release any caught loop.
          </p>
          <ActionRow>
            <Button variant="outline" onClick={() => setDiscardOpening(null)}>
              Keep editing
            </Button>
            <Button
              disabled={
                waiting ||
                disabled ||
                !!draftCount ||
                !!state.save?.running ||
                state.session !== discardOpening.session ||
                state.revision !== discardOpening.revision
              }
              onClick={() => {
                setDiscardOpening(null);
                if (copyOnEdit) void resolveMixedCopy(false);
                else
                  void command(
                    { kind: 'discard_changes' },
                    false,
                    discardOpening,
                  );
              }}
            >
              Discard edits and reload
            </Button>
          </ActionRow>
          {(state.session !== discardOpening.session ||
            state.revision !== discardOpening.revision) && (
            <p role="status">
              The rig changed. Reopen Discard to review the current version.
            </p>
          )}
        </AdjustmentDialog>
      )}
      {leaving && (
        <AdjustmentDialog
          title="Discard unsaved changes?"
          onCancel={() => leave(false)}
        >
          <p>
            {rig.displayName ?? matching?.manifest.name ?? 'This preset'} has
            unsaved changes. Opening {leaving.name} will discard these edits.
            Choose Keep editing to return to the rig and save them.
          </p>
          <ActionRow>
            <Button variant="outline" onClick={() => leave(false)}>
              Keep editing
            </Button>
            <Button onClick={() => leave(true)}>Discard and open</Button>
          </ActionRow>
        </AdjustmentDialog>
      )}
      {discarding && (
        <AdjustmentDialog
          title="Discard unsaved changes?"
          onCancel={() => setDiscarding(null)}
        >
          <p>
            {rig.displayName ?? matching?.manifest.name ?? 'This preset'} has
            unsaved changes. Opening {discarding.name} will discard these edits.
            Choose Keep editing to return to the rig and save them.
          </p>
          <ActionRow>
            <Button variant="outline" onClick={() => setDiscarding(null)}>
              Keep editing
            </Button>
            <Button onClick={() => void choose(discarding, true)}>
              Discard and open
            </Button>
          </ActionRow>
        </AdjustmentDialog>
      )}
      {/* Focus says it on the card over the map. */}
      {(state.phase !== 'running' || switching) &&
        !(focus && performSwitching && !state.waiting_for_device) && (
          <Caption role="status">
            {switching
              ? 'Changing preset…'
              : state.waiting_for_device
                ? WAITING_FOR_DEVICE
                : state.phase === 'starting'
                  ? 'Preparing sound…'
                  : state.phase === 'failed'
                    ? 'Audio needs attention'
                    : 'Audio stopped'}
          </Caption>
        )}
    </>
  );
}
