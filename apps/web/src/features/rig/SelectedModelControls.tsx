// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowsSplit,
  MusicNotes,
  SlidersHorizontal,
  Waveform,
} from '@phosphor-icons/react';

import { Button } from '@oxidal/design-system/components/button';
import {
  SettingGroup,
  SettingRow,
} from '@oxidal/design-system/patterns/settings-page';

import { ArtworkDeck } from '../../AssetArtwork';
import { routeAfter } from '../../rigChain';
import { controlGroup } from '../../rigControls';
import { lv2Effect } from '../../rigDraft';
import { SlotChooser } from '../../SlotChooser';
import { ToneDetails } from '../../ToneDetails';
import { rigBusy } from './mixedRigViewModel';
import { BLOCK_ENABLED_SUFFIX_OPTIONAL_LANE } from './nativeLanes';
import type { RigViewProps } from './useMixedRigSession';

/**
 * Model controls of the selected native block: control groups, model
 * selection, Change model, Add, artwork, tone details and stage capture.
 * @see docs/interface.md
 */
export function SelectedModelControls({
  rig,
  vm,
  inPanel = false,
}: RigViewProps & {
  /**
   * In the block panel: no Change model, Add, artwork or tone card, which
   * the panel (Change…, its picture and credit) and the Rig's bar (Add)
   * already show; the chain's control sets as one titled row.
   */
  inPanel?: boolean;
}) {
  const waiting = rigBusy(vm, rig);
  const { adding, setAdding, setInsertion, setNativeSelection, setPicker } =
    rig;
  const {
    controls,
    eqBlock,
    eqBlocks,
    inLane,
    nativeModels,
    nativeTarget,
    running,
    selected,
    selectedModel,
    selectedToneId,
    slots,
    stageRole,
    state,
    wholeNative,
  } = vm;
  const after =
    selected && (vm.editable || vm.sceneMixRouting)
      ? routeAfter(vm.fullRoute, selected.id)
      : null;
  // The chain's control sets (Tone, Gate, Pitch, Stereo) and its blocks.
  const targets = selected && (
    <>
      {(
        [
          ['global', 'Tone', SlidersHorizontal],
          ['gate', 'Gate', Waveform],
          ['pitch', 'Pitch', MusicNotes],
          ['stereo', 'Stereo', ArrowsSplit],
        ] as const
      )
        .filter(([target]) =>
          controls.some(
            (c) =>
              c.target.kind === 'native' &&
              !c.target.parameter.startsWith('block:') &&
              controlGroup(c.target.parameter) ===
                (target === 'global' ? 'tone' : target),
          ),
        )
        .map(([target, title, Icon]) => (
          <Button
            key={target}
            variant="ghost"
            aria-pressed={nativeTarget === target}
            disabled={waiting}
            onClick={() => setNativeSelection({ node: selected.id, target })}
          >
            <Icon aria-hidden="true" />
            {title}
          </Button>
        ))}
      {/* Scene lanes select models by their tiles; other rigs list them here. */}
      {!inLane &&
        eqBlocks.map((block, index) => {
          const control = controls.find(
            (c) =>
              c.target.kind === 'native' &&
              c.target.parameter === `block:${block.block_id}:enabled`,
          );
          const title =
            control?.label.replace(BLOCK_ENABLED_SUFFIX_OPTIONAL_LANE, '') ??
            'Model';
          return (
            <Button
              key={block.block_id}
              variant="outline"
              aria-label={`Select model ${index + 1}`}
              aria-pressed={nativeTarget === block.block_id}
              disabled={waiting}
              className="h-auto min-h-11 max-w-full min-w-0 whitespace-normal"
              onClick={() =>
                setNativeSelection({
                  node: selected.id,
                  target: block.block_id,
                })
              }
            >
              <span className="min-w-0 break-words">
                {index + 1} · {title}
              </span>
            </Button>
          );
        })}
    </>
  );
  return (
    <>
      {running && selected && wholeNative && inPanel && (
        <SettingGroup title="TONE3000 chain">
          <SettingRow
            label="Controls shown"
            caption="The chain's tone, gate, pitch and stereo settings, or one of its blocks."
            stacked
          >
            <div
              className="flex flex-wrap items-center gap-2"
              aria-label="Native model controls"
            >
              {targets}
            </div>
          </SettingRow>
        </SettingGroup>
      )}
      {running && selected && wholeNative && !inPanel && (
        <div
          className="flex flex-wrap items-center gap-2"
          aria-label="Native model controls"
        >
          {targets}
          <div className="ml-auto flex flex-wrap gap-2">
            {eqBlock && (
              <Button
                variant="outline"
                disabled={waiting}
                onClick={() =>
                  setPicker({
                    opening: state,
                    node: selected.id,
                    target: eqBlock.block_id,
                    name: 'Selected model',
                    insert: false,
                  })
                }
              >
                Change model
              </Button>
            )}
          </div>
        </div>
      )}
      {running && selected && wholeNative && (
        <>
          {(slots.length > 0 || after) && (
            <Button
              variant="outline"
              aria-label="Add block"
              disabled={waiting}
              onClick={() => setAdding(true)}
            >
              Add
            </Button>
          )}
          {adding && selected && state.configured && (
            <SlotChooser
              sampleRate={state.configured.stream?.input?.sample_rate ?? 48000}
              presetName={rig.matching?.manifest.name ?? 'this preset'}
              modified={!!vm.changed}
              allowEffects={!!after}
              modelsAllowed={slots.length > 0}
              choosePosition
              placement="here"
              afterNativeChain
              onCancel={() => setAdding(false)}
              onBranch={
                after
                  ? () => {
                      setAdding(false);
                      rig.setCanvasChoice({ kind: 'split', at: after });
                    }
                  : undefined
              }
              onModel={(format) => {
                setAdding(false);
                setInsertion({ opening: state, node: selected.id, format });
              }}
              onEffect={(plugin) => {
                setAdding(false);
                if (after) void rig.insertBlock(after, lv2Effect(plugin));
              }}
            />
          )}
        </>
      )}
      {running && selectedModel && (
        <ArtworkDeck model id={selectedModel.asset} />
      )}
      {running && selectedToneId != null && !inPanel && (
        <ToneDetails toneId={selectedToneId} />
      )}
      {running &&
        selected &&
        nativeModels &&
        !wholeNative &&
        eqBlock &&
        !inPanel && (
          <Button
            variant="outline"
            disabled={waiting}
            onClick={() =>
              setPicker({
                opening: state,
                node: selected.id,
                target: eqBlock.block_id,
                name: stageRole === 'cab' ? 'Cab IR' : 'Amp capture',
                insert: false,
                allowedFormat: stageRole === 'cab' ? 'ir' : 'nam',
              })
            }
          >
            {stageRole === 'cab' ? 'Change cab IR' : 'Change amp capture'}
          </Button>
        )}
    </>
  );
}
