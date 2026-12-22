// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useContext } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  RigPreferences as Panel,
  RigPreferencesButton as Trigger,
  RigSpillover,
} from '@oxidal/design-system/patterns/rig-preferences';

import { useResource } from '../../resourceContext';
import { EvenOutPreset } from './EvenOutPreset';
import { rigBusy } from './mixedRigViewModel';
import { SpilloverContext, spilloverEdit } from './spillover';
import type { RigViewProps } from './useMixedRigSession';
import { usePerformanceEditor } from './usePerformanceEditor';

function Performance(props: RigViewProps) {
  const performance = usePerformanceEditor(props);
  return (
    <>
      <Button
        variant="outline"
        disabled={!performance.open}
        onClick={performance.open}
      >
        Rig performance
      </Button>
      {performance.sheet}
    </>
  );
}
function Spillover() {
  const context = useContext(SpilloverContext);
  if (!context) return null;
  const { rig, vm } = context;
  const opened = rig.matching;
  const recall = opened?.manifest.oxidal?.recall;
  if (!opened || !recall) return null;
  const blocked = vm.protected
    ? 'Turn off Protect to edit spillover.'
    : !vm.running
      ? 'Start this rig to edit spillover.'
      : vm.draftCount || rig.sceneSharing.conflict || rig.edit
        ? 'Finish the current edit before changing spillover.'
        : rigBusy(vm, rig)
          ? 'Wait for the rig to finish loading.'
          : undefined;
  return (
    <>
      <Performance {...context} />
      <RigSpillover
        key={opened.revision}
        preserve={recall.tails === 'preserve'}
        blocked={blocked}
        apply={(preserve) =>
          void rig.rebuild(
            ({ opened, name }) => spilloverEdit(opened, name, preserve),
            { discoverPlugins: false, keepLiveSound: true },
          )
        }
      />
    </>
  );
}

/** @see docs/interface.md */
export function RigPreferences() {
  return (
    <Panel resource={useResource()}>
      <Spillover />
      <EvenOutPreset />
    </Panel>
  );
}
export function RigPreferencesButton() {
  return (
    <Trigger resource={useResource()}>
      <Spillover />
      <EvenOutPreset />
    </Trigger>
  );
}
