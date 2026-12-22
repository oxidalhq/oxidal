// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { StartAudio } from './api';

export { BUFFER_SIZES } from '@oxidal/design-system/lib/buffer-sizes';

/** Device buffer length in ms: period size × periods at the session rate. */
export function bufferMs(
  stream: Pick<
    StartAudio['stream']['input'],
    'period_frames' | 'periods' | 'sample_rate'
  >,
) {
  return stream.sample_rate > 0
    ? (1000 * stream.period_frames * stream.periods) / stream.sample_rate
    : 0;
}
