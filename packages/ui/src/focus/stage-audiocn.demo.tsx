// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Button } from '../components/ui/button';
import { SoundPad, SoundPadGrid, SoundPadLabel } from './audiocn/sound-pad';

/** The tuning, beside the Stage buttons. Press it for the full tuner. */
export function TuningButton({
  muted,
  openTuner,
}: {
  muted: boolean;
  openTuner: () => void;
}) {
  return (
    <div className="rf-row rf-paper">
      <Button variant="ghost" onClick={openTuner}>
        {muted ? (
          'Muted'
        ) : (
          <>
            <span className="font-mono">E2</span>
            <span className="max-sm:sr-only">In tune</span>
          </>
        )}
        <span className="sr-only">, simulated. Open tuner</span>
      </Button>
    </div>
  );
}

export function ScenePads({
  scenes,
  active,
  recall,
}: {
  scenes: { id: string; name: string }[];
  active?: string;
  recall: (id: string) => void;
}) {
  return (
    <SoundPadGrid
      aria-label="Scene pads"
      columns={Math.min(5, Math.max(2, scenes.length))}
      hotkeys
      className="w-full"
    >
      {scenes.map((s, i) => (
        <SoundPad
          key={s.id}
          hotkey={i < 9 ? String(i + 1) : undefined}
          playing={s.id === active}
          aria-pressed={s.id === active}
          onTrigger={() => recall(s.id)}
          onStop={() => recall(s.id)}
        >
          <SoundPadLabel>
            {i + 1} {s.name}
          </SoundPadLabel>
        </SoundPad>
      ))}
    </SoundPadGrid>
  );
}
