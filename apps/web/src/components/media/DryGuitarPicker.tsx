// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { DryGuitars } from '@oxidal/design-system/widgets/dry-guitars';

import { formatTime } from '../../lib/playerClock';
import { durationOf, useSessionMedia } from './sessionMedia';

// The Player can be open away from the Rig's own Tools.
const openRecordings = () => {
  window.location.hash = 'library/di';
};

/**
 * Plays a DI recording through the current preset. The device feeds it into
 * the rig in place of the live guitar, beside whatever the player is playing.
 * @see docs/media.md
 */
export function DryGuitarPicker({
  connected = true,
  variant,
  onOpenAll = openRecordings,
}: {
  connected?: boolean;
  variant?: 'ghost' | 'outline';
  onOpenAll?: () => void;
}) {
  const { library, player, refusal, clearRefusal, send } = useSessionMedia();
  const guitar = player?.dryGuitar;
  return (
    <DryGuitars
      variant={variant}
      guitars={(library?.assets ?? [])
        .filter((asset) => asset.kind === 'di')
        .map((asset) => ({
          id: asset.id,
          name: asset.title,
          length: formatTime(durationOf(asset)),
        }))}
      chosen={guitar?.asset ?? undefined}
      playing={guitar?.playing}
      repeat={guitar?.repeat ?? true}
      waits={connected ? undefined : 'Waiting for the device.'}
      problem={refusal || (guitar?.reason ?? undefined)}
      onPlay={(asset) => {
        clearRefusal();
        void send({ kind: 'play_dry_guitar', asset });
      }}
      onStop={() => void send({ kind: 'stop_dry_guitar' })}
      onRepeat={(repeat) =>
        void send({ kind: 'set_dry_guitar_repeat', repeat })
      }
      onOpenAll={onOpenAll}
    />
  );
}
