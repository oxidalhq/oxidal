// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useState } from 'react';

import {
  AppShell,
  type Destination,
  PlayingPreset,
} from '../patterns/app-shell';
import { ToolDockDemo } from '../patterns/tool-dock.demo';
import { READINGS } from './fixtures';

/** The shell every screen story uses, with the fixture readings and the now-playing line. */
export function Screen({
  destination,
  children,
  playing = 'Rhythm section',
  status,
}: {
  status?: 'simple' | 'detailed';
  destination: Destination;
  children: ReactNode;
  playing?: string | null;
}) {
  const [where, setWhere] = useState<Destination>(destination);
  return (
    <AppShell
      destination={where}
      onNavigate={setWhere}
      readings={READINGS}
      status={status}
      nowPlaying={<PlayingPreset name={playing} />}
    >
      <ToolDockDemo>{children}</ToolDockDemo>
    </AppShell>
  );
}
