// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { sceneColour } from '@oxidal/design-system/lib/scene-colours';
import { ChangeScope } from '@oxidal/design-system/widgets/change-scope';

import { sharedNote } from './sceneKnobs';
import type { RigViewProps } from './useMixedRigSession';

/**
 * Says whether a turned knob changes the playing scene or every scene, and
 * which of the block's knobs cannot differ. Nothing without two scenes.
 * @see docs/interface.md
 */
export function KnobScope({
  rig,
  vm,
  knobs,
  capture = false,
  onEditScenes,
}: RigViewProps & {
  knobs: { label: string; own: boolean }[];
  /** An amp or cabinet, whose tone settings are shared by every scene. */
  capture?: boolean;
  onEditScenes?: () => void;
}) {
  const control = vm.state.control;
  const scenes = control?.scenes?.scenes ?? [];
  if (!control || scenes.length < 2) return null;
  const note = sharedNote(control, knobs);
  const at = scenes.findIndex((s) => s.id === vm.soundingScene?.id);
  const sceneName = vm.soundingScene?.name ?? 'This scene';
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2">
      <ChangeScope
        size="xs"
        className="-ml-1.5 max-w-full"
        scope={rig.knobScope}
        sceneName={sceneName}
        sceneColour={at >= 0 ? sceneColour(at) : undefined}
        presetName="All scenes"
        // With no knob of its own, a scene can only switch the block.
        what={knobs.some((k) => k.own) ? undefined : 'On or off'}
        sceneAbout={
          capture
            ? `${sceneName} keeps its own gains, mix and block on or off. The model, its size, EQ and tone settings change every scene.`
            : `${sceneName} keeps its own knobs and its block on or off. Moving or removing a block changes every scene.`
        }
        onScope={rig.setKnobScope}
        onEditScenes={onEditScenes}
      />
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  );
}
