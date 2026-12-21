// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import {
  EvenOutPresetPanel,
  MatchedComparisonPanel,
} from '../patterns/rig-levels';
import {
  RigPreferences,
  RigPreferencesButton,
  RigSpillover,
} from '../patterns/rig-preferences';
import { previewLevels } from './rig-model';

export function PreviewPreferences({
  button = false,
  compare = false,
}: {
  button?: boolean;
  compare?: boolean;
}) {
  const Container = button ? RigPreferencesButton : RigPreferences;
  const [preserve, setPreserve] = useState(false);
  const [measured, measure] = useState(false);
  const [ready, prepare] = useState(false);
  const [side, select] = useState<number>();
  return (
    <Container
      resource={{
        state: 'live',
        timing: {
          over: false,
          text: `${(previewLevels.dsp / 50).toFixed(2)} / 2.00 ms`,
        },
        sceneName: 'Lead',
        offset: 1.5,
        presetXruns: 0,
        silentOutput: false,
      }}
    >
      <RigSpillover preserve={preserve} apply={setPreserve} />
      <EvenOutPresetPanel
        preset={{ kind: 'rig', id: 'fc22ae7829' }}
        pending={false}
        running={false}
        measure={() => measure(true)}
        job={
          measured
            ? { running: false, done: 4, total: 4, measured: 4 }
            : undefined
        }
      />
      {compare && (
        <MatchedComparisonPanel
          ready={ready}
          side={side}
          play={select}
          stop={() => select(undefined)}
          busy={false}
          disabled={false}
          prepare={() => prepare(true)}
        />
      )}
    </Container>
  );
}
