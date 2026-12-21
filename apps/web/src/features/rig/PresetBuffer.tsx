// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useSyncExternalStore } from 'react';

import {
  PresetBufferOffer,
  ReviewPresetBuffer,
} from '@oxidal/design-system/patterns/preset-buffer';

import type { StartAudio } from '../../api';
import { requestScreen } from '../../screenNavigation';
import type { LoadAdvisory } from '../library/oxidal/oxidalSounds.model';

type Suggestion = { name: string; from: number; frames: number };
let suggestion: Suggestion | null = null;
const listeners = new Set<() => void>();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
};
const read = () => suggestion;
function set(next: Suggestion | null) {
  suggestion = next;
  for (const notify of listeners) notify();
}

export function ReviewBuffer({
  name,
  advice,
  close,
}: {
  name: string;
  advice: LoadAdvisory;
  close: () => void;
}) {
  const frames = advice.suggestedFrames;
  if (!frames) return null;
  return (
    <ReviewPresetBuffer
      frames={frames}
      review={() => {
        set({ name, from: advice.frames, frames });
        close();
        requestScreen({ screen: 'settings', section: 'audio' });
      }}
    />
  );
}

type Stream = StartAudio['stream'];
export function PresetBuffer({
  stream,
  onChange,
}: {
  stream: Stream;
  onChange: (value: Stream) => void;
}) {
  const offer = useSyncExternalStore(subscribe, read, () => null);
  if (!offer || stream.input.period_frames !== offer.from) return null;
  return (
    <PresetBufferOffer
      frames={offer.frames}
      name={offer.name}
      dismiss={() => set(null)}
      useBuffer={() => {
        onChange({
          ...stream,
          input: { ...stream.input, period_frames: offer.frames },
          output: { ...stream.output, period_frames: offer.frames },
        });
        set(null);
      }}
    />
  );
}
