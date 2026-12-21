// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useState } from 'react';

import {
  type DockLayout,
  layoutOf,
  placeOf,
  setZone,
  useDockLayout,
} from '@oxidal/design-system/lib/dock-layout';

import { VenueProvider } from '../../components/media/VenueEq';
import { TunerProvider } from '../../GlobalTuner';
import { usePerform } from '../../performState';
import { AppDock } from '../dock/AppDock';
import { LinkedSheetProvider } from './LinkedSheet';

/**
 * The tools kept beside every screen and what they share: the linked chord
 * sheet, the tuner (listening only while it shows) and the venue EQ. Moving
 * a tool is presentation only: it sends no player or rig command.
 * @see docs/interface.md
 */
export function PerformanceTools({
  connected,
  slow = false,
  stage = false,
  tunerOpen = false,
  rig = false,
  rigHasCanvas = true,
  focus = false,
  library,
  footer,
  children,
}: {
  connected: boolean;
  slow?: boolean;
  stage?: boolean;
  tunerOpen?: boolean;
  /** The Rig is showing: it offers its set list. */
  rig?: boolean;
  /** Without a canvas the app must host the bottom dock itself. */
  rigHasCanvas?: boolean;
  focus?: boolean;
  library?: ReactNode;
  /** The product footer, shown over the Rig except on stage or while performing. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  // Keep the page mounted and the two layouts independent when switching views.
  const classicDock = useDockLayout('oxidal.dock.v1', layoutOf({}));
  const focusDock = useDockLayout('oxidal.dock.focus.v1', layoutOf({}));
  const [editLayout, saveLayout] = focus ? focusDock : classicDock;
  const { on } = usePerform();
  const performing = focus && rig && on;
  // A wide side tool can hide a whole bank of switches. Fold it for the
  // performance, keeping the mounted tools and the player's editing layout.
  const [showLayout, setShowLayout] = useState<DockLayout | null>(null);
  if (!performing && showLayout) setShowLayout(null);
  const layout = performing
    ? (showLayout ??
      setZone(setZone(editLayout, 'left', { collapsed: true }), 'right', {
        collapsed: true,
      }))
    : editLayout;
  const setLayout = performing ? setShowLayout : saveLayout;
  return (
    <LinkedSheetProvider connected={connected} slow={slow}>
      <TunerProvider
        watch={tunerOpen || placeOf(layout, 'tuner') !== 'closed'}
        start={tunerOpen}
        slow={slow}
      >
        <VenueProvider connected={connected}>
          <AppDock
            focus={focus}
            library={library}
            layout={layout}
            onLayout={setLayout}
            connected={connected}
            stage={stage}
            setList={rig}
            placeBottom={!rig || (focus && !rigHasCanvas)}
          >
            {children}
          </AppDock>
          {rig && !stage && !performing && footer}
        </VenueProvider>
      </TunerProvider>
    </LinkedSheetProvider>
  );
}
