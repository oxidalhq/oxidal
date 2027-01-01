// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { FocusCard } from '@oxidal/design-system/widgets/focus-card';

import type { RigBlockVM } from '../rigChain';

/** One block's card on the Rig, the same in Map and Tree. */
export function RigCard({ block: t, pin }: { block: RigBlockVM; pin: number }) {
  return (
    <FocusCard
      name={t.label}
      category={t.type ?? t.caption}
      enabled={t.on}
      icon={t.face}
      pin={pin}
      unsaved={t.unsaved}
      matched={t.matched}
      brand={t.brand}
      detail={t.detail}
      photo={t.photo}
      drawing={t.drawing}
      art={t.art}
      readings={t.readings}
      knobs={t.knobs}
      summary={t.preview ?? (t.on ? '' : t.caption)}
    />
  );
}
