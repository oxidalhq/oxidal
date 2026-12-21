// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Button } from '../components/ui/button';
/** @see docs/audio.md */
export function ReviewPresetBuffer({
  frames,
  review,
}: {
  frames: number;
  review: () => void;
}) {
  return (
    <Button variant="outline" onClick={review}>
      Review {frames} samples in Audio
    </Button>
  );
}
export function PresetBufferOffer({
  name,
  frames,
  useBuffer,
  dismiss,
}: {
  name: string;
  frames: number;
  useBuffer: () => void;
  dismiss: () => void;
}) {
  return (
    <div className="grid gap-2 rounded-lg border p-3 text-sm">
      <p>
        {name} · Try {frames} samples. Apply the change below to restart audio,
        then open the preset again.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={useBuffer}>
          Use {frames} samples
        </Button>
        <Button variant="ghost" onClick={dismiss}>
          Dismiss
        </Button>
      </div>
    </div>
  );
}
