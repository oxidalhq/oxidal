// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useState } from 'react';

import {
  RigBottomTabs,
  type RigDestination,
  RigTopBar,
} from '../patterns/rig-top-bar';
import { ResourceStrip } from '../widgets/resource-strip';
import { READINGS } from './fixtures';

/**
 * The Rig screen's frame: the dark top bar (menu, peaks, health) on a tablet
 * or wider, the bottom tabs on a phone, and the Rig filling the height
 * between them. Detailed status adds the full resource strip under the bar.
 */
export function RigScreen({
  status = 'simple',
  footer,
  children,
}: {
  status?: 'simple' | 'detailed';
  /** The product footer: a quiet line over the bottom edge. It takes no space. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const [where, setWhere] = useState<RigDestination>('rig');
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <RigTopBar
        destination={where}
        onNavigate={setWhere}
        levels={{ input: [-14, -16], output: [-9, -10] }}
        readings={READINGS}
      />
      {status === 'detailed' && (
        <aside aria-label="DSP and system resources">
          <ResourceStrip readings={READINGS} />
        </aside>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {children}
        {footer && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[3] flex justify-center [&_a]:pointer-events-auto">
            {footer}
          </div>
        )}
      </div>
      <RigBottomTabs destination={where} onNavigate={setWhere} />
    </div>
  );
}
