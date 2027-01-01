// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import type { RigNotice } from '@oxidal/design-system/patterns/compact-rig';

import { type MidiMap, midiMap, type RigAudioState } from '../../api';
import { requestScreen } from '../../screenNavigation';
import { useBankControllers } from './useBankControllers';

/** What a footswitch controller with Auto Scene does now, in words. */
export function useAutoScene(control?: RigAudioState['control']) {
  const session = control?.session;
  const mapped = !!control?.midi?.input_ports?.length;
  const [mapping, setMapping] = useState<MidiMap>();
  const controllers = useBankControllers(mapped ? mapping : undefined, control);
  useEffect(() => {
    if (!mapped) return;
    let request = 0;
    function refresh() {
      const current = ++request;
      void midiMap()
        .then((map) => {
          if (current === request) setMapping(map);
        })
        .catch(() => {
          if (current === request) setMapping(undefined);
        });
    }
    refresh();
    window.addEventListener('oxidal-bank-change', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      request++;
      window.removeEventListener('oxidal-bank-change', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [session, mapped]);
  const automatic = controllers.filter((c) => c.autoScene);
  const active = automatic.find((c) => c.autoScene !== 'Rigs') ?? automatic[0];
  return active?.autoScene
    ? {
        value:
          controllers.length > 1
            ? `${active.source + 1}·${active.autoScene}`
            : active.autoScene,
        title: automatic
          .map((c) => [c.label, c.hint].filter(Boolean).join('. '))
          .join(' · '),
        line:
          active.autoScene === 'Rigs'
            ? 'Footswitch picks rigs'
            : active.autoScene.includes('again')
              ? active.hint?.replace(/\.$/, '')
              : 'Footswitch picks scenes',
      }
    : undefined;
}

/**
 * The line under a phone's level readings: a controller that has gone, or what
 * its switches do now. A wide screen shows both beside the meters.
 * @see docs/interface.md
 */
export function usePhoneNotice(state: RigAudioState): RigNotice | undefined {
  const auto = useAutoScene(state.control);
  const midi = state.control?.midi;
  if (!midi) return undefined;
  const online = midi.connected || midi.sources?.some((s) => s.connected);
  if (state.configured?.midi?.input && !online)
    return {
      text: 'MIDI not connected',
      onFix: () => requestScreen({ screen: 'settings', section: 'midi' }),
    };
  return auto?.line ? { text: auto.line } : undefined;
}
