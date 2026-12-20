import { useSyncExternalStore } from 'react';

import { Button } from '@oxidal/design-system/components/button';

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
    <Button
      variant="outline"
      onClick={() => {
        set({ name, from: advice.frames, frames });
        close();
        requestScreen({ screen: 'settings', section: 'audio' });
      }}
    >
      Review {frames} samples in Audio
    </Button>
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
    <div className="grid gap-2 rounded-lg border p-3 text-sm">
      <p>
        {offer.name} · Try {offer.frames} samples. Apply the change below to
        restart audio, then open the preset again.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => {
            onChange({
              ...stream,
              input: { ...stream.input, period_frames: offer.frames },
              output: { ...stream.output, period_frames: offer.frames },
            });
            set(null);
          }}
        >
          Use {offer.frames} samples
        </Button>
        <Button variant="ghost" onClick={() => set(null)}>
          Dismiss
        </Button>
      </div>
    </div>
  );
}
