// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Notice } from '../components/ui/notices';
import type { GigProps } from './gig-mode';

/** The notice's place in the tray. Gig Mode covers the tray, so it reads it. */
export const HEAVY_RIG = 'rig-heavy';

const SWITCH = 'Switch to Lite';

/**
 * What the player reads when a preset needs more than the device has. The
 * button changes the sound only when it is pressed.
 */
export function heavyRigNotice({
  lite,
  protect,
  onLite,
  onAudioSetup,
}: {
  /** Some captures still play in Full. */
  lite: boolean;
  protect: boolean;
  /** Absent while the preset cannot be changed. */
  onLite?: () => void;
  onAudioSetup?: () => void;
}): Notice {
  const problem = 'This preset is too heavy. The sound is dropping out.';
  if (lite && protect)
    return {
      tone: 'warning',
      text: `${problem} Turn off Protect to switch it to Lite.`,
    };
  if (lite)
    return {
      tone: 'warning',
      text: `${problem} Switching to Lite stops it briefly.`,
      action: onLite && { label: SWITCH, run: onLite },
    };
  return {
    tone: 'warning',
    text: `${problem} Turn off some blocks or use a larger buffer.`,
    action: onAudioSetup && { label: 'Audio settings', run: onAudioSetup },
  };
}

/** The same message in Gig Mode, short enough to read from standing height. */
export function heavyRigTrouble(
  notice: Notice | undefined,
): GigProps['trouble'] {
  if (!notice) return undefined;
  const lite = notice.action?.label === SWITCH;
  return {
    title: 'Preset too heavy',
    detail: lite ? 'Lite stops the sound briefly' : 'The sound is dropping out',
    action: lite ? notice.action : undefined,
  };
}
