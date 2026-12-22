// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useCallback, useEffect, useState } from 'react';

import {
  type ProcessingChoice,
  RigPerformance,
  type ScreenRequest,
} from '@oxidal/design-system/patterns/rig-performance';

import {
  type NativeDefaults,
  nativeDefaults,
  screenPerformance,
} from '../../api';
import { requestScreen } from '../../screenNavigation';
import { rigBusy } from './mixedRigViewModel';
import {
  processingEdit,
  processingInstances,
  processingKey,
} from './rigProcessing';
import type { RigViewProps } from './useMixedRigSession';

/** Tie a draft to one playing revision. Switching rigs unmounts the sheet. */
export function RigPerformanceEditor({
  rig,
  vm,
  close,
}: RigViewProps & { close: () => void }) {
  const { matching } = rig;
  const [defaults, setDefaults] = useState<NativeDefaults['settings'] | null>();
  const needsDefaults = matching?.manifest.tone3000.instances.some(
    (i) => !i.partition,
  );
  useEffect(() => {
    if (!needsDefaults) return;
    let active = true;
    void nativeDefaults().then(
      (result) => {
        if (active) setDefaults(result.settings);
      },
      () => {
        if (active) setDefaults(null);
      },
    );
    return () => {
      active = false;
    };
  }, [needsDefaults]);
  const control = vm.state.control;
  const session = control?.session;
  const revision = control?.revision;
  const source = control?.source_revision;
  const scenes = control?.scenes?.scenes;
  const screen = useCallback(
    async (request: ScreenRequest, signal: AbortSignal) => {
      if (!session || revision == null || !source)
        throw new Error('Start the rig before testing.');
      const result = await screenPerformance(
        { ...request, session, revision, source_revision: source },
        signal,
      );
      return {
        ...result,
        processing: result.processing as ProcessingChoice,
        rows: result.rows.map((row) => ({
          ...row,
          scene:
            row.revision === source
              ? (scenes?.find(({ id }) => id === row.scene)?.name ??
                row.scene ??
                null)
              : (row.scene ?? null),
          from: row.from ?? null,
          lufs: row.lufs ?? null,
        })),
      };
    },
    [session, revision, source, scenes],
  );
  if (!matching) return null;
  const blocked = vm.protected
    ? 'Turn off Protect to change rig performance.'
    : !vm.running
      ? 'Start this rig to change processing.'
      : vm.draftCount || rig.sceneSharing.conflict || rig.edit
        ? 'Finish the current edit before changing processing.'
        : rigBusy(vm, rig)
          ? 'Wait for the rig to finish loading.'
          : undefined;

  return (
    <RigPerformance
      key={matching.revision}
      defaults={defaults}
      screen={control ? screen : undefined}
      screenRevision={JSON.stringify([
        session,
        revision,
        source,
        vm.state.configured?.stream,
      ])}
      bankNames={Object.fromEntries([
        [matching.revision, matching.manifest.name],
        ...(control?.prepared ?? []).map((item) => [item.revision, item.name]),
      ])}
      initial={
        (matching.manifest.extensions[processingKey] as
          ProcessingChoice | undefined) ?? { enabled: false }
      }
      stream={vm.running ? vm.state.configured?.stream.input : undefined}
      instances={processingInstances(
        matching,
        vm.state.control?.authoring ?? [],
      )}
      blocked={blocked}
      apply={(choice) => {
        if (blocked) return;
        close();
        void rig.rebuild(
          ({ opened, name }) => processingEdit(opened, name, choice),
          { discoverPlugins: false, keepLiveSound: true, keepScene: true },
        );
      }}
      audio={() => {
        close();
        requestScreen({ screen: 'settings', section: 'audio' });
      }}
      close={close}
    />
  );
}
