// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { useNotice } from '@oxidal/design-system/notices';
import {
  HEAVY_RIG,
  heavyRigNotice,
} from '@oxidal/design-system/patterns/heavy-rig';
import type { ProcessingChoice } from '@oxidal/design-system/patterns/rig-performance';

import { useMonitorFeed } from '../../monitorFeed';
import { type HeavyWatch, liteChoice, watchHeavyRig } from './heavyRig';
import {
  processingBlocked,
  processingEdit,
  processingInstances,
  processingKey,
} from './rigProcessing';
import type { MixedRigSession } from './useMixedRigSession';

/** Says so when the playing preset is too heavy, with one tap to Lite.
 * @see docs/performance.md */
export function useHeavyRigNotice(
  rig: MixedRigSession,
  epaper: boolean,
  onAudioSetup?: () => void,
) {
  const { snapshot, disconnected } = useMonitorFeed(epaper ? 5000 : 1000);
  const [watch, setWatch] = useState<HeavyWatch | null>(null);
  const { view: vm, matching } = rig;
  const revision = vm?.state.configured?.revision;
  const audio = snapshot?.audio;
  const next =
    vm?.running && revision && audio && !disconnected && audio.deadline_us > 0
      ? watchHeavyRig(watch, {
          revision,
          frames: audio.frames,
          sampleRate: snapshot.stream?.input.sample_rate ?? 48_000,
          late: audio.deadline_misses ?? 0,
          p95: audio.process_us_p95 / audio.deadline_us,
        })
      : null;
  if (next !== watch && (next || watch)) setWatch(next);

  const heavy = !!next?.heavy && matching?.revision === revision;
  const lite =
    heavy && vm && matching
      ? liteChoice(
          matching.manifest.extensions[processingKey] as
            ProcessingChoice | undefined,
          processingInstances(matching, vm.state.control?.authoring ?? []),
        )
      : null;
  useNotice(
    HEAVY_RIG,
    heavy && vm && !rig.editing
      ? heavyRigNotice({
          protect: vm.protected,
          onLite:
            lite && !processingBlocked(vm, rig)
              ? () =>
                  void rig.rebuild(
                    ({ opened, name }) => processingEdit(opened, name, lite),
                    {
                      discoverPlugins: false,
                      keepLiveSound: true,
                      keepScene: true,
                    },
                  )
              : undefined,
          lite: !!lite,
          onAudioSetup,
        })
      : null,
  );
}
