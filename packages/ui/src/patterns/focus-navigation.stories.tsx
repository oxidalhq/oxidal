// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Stack } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { layoutOf, moveTool } from '../lib/dock-layout';
import { CompactWorkspace, useVerticalRig } from '../lib/use-media';
import { Guitars } from '../screens/guitars';
import { Levels } from '../screens/levels';
import { Library } from '../screens/library';
import { Settings } from '../screens/settings';
import { ChainCanvas } from '../widgets/chain-canvas';
import { SERIAL } from '../widgets/chain-canvas.fixtures';
import { CommandSearch } from '../widgets/command-search';
import { AppShell, type Destination } from './app-shell';
import { DockZones } from './dock-zones';
import { RigSheet } from './rig-sheet';

export default {
  title: 'Focus/Experience/Navigation',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

const pages = {
  library: { title: 'Library', body: <Library /> },
  settings: { title: 'Settings', body: <Settings /> },
  guitars: { title: 'Guitars', body: <Guitars /> },
  levels: { title: 'Levels', body: <Levels /> },
};

// A navigation exercise. Move the map and select a block before leaving it.
function ReturnToRig() {
  const phone = useVerticalRig();
  const [route, go] = useState<Destination>('rig');
  const [layout, setLayout] = useState(() => layoutOf({}));
  const [selected, choose] = useState<string | null>('delay');
  const [muted, mute] = useState(false);
  const [search, find] = useState(false);
  const page = route === 'rig' ? null : pages[route];
  const close = () => go('rig');
  return (
    <AppShell
      destination="rig"
      onNavigate={go}
      onSearch={() => find(true)}
      bar="focus"
      readings={{ cpu: 24, dsp: { p95: 0.31, peak: 0.42 } }}
      capsule={{
        rig: true,
        status: { word: 'Simulated' },
        muted,
        onMute: mute,
        menu: [],
        playing: true,
        inputLevel: null,
        keepOpen: true,
        presetName: 'Evening show',
      }}
    >
      <div className="relative -mt-16 h-dvh">
        <DockZones
          focus
          layout={phone ? layoutOf({}) : layout}
          onLayout={setLayout}
          tools={[
            {
              id: 'library',
              title: 'Library',
              icon: <Stack />,
              content: (
                <CompactWorkspace.Provider value>
                  <Library />
                </CompactWorkspace.Provider>
              ),
            },
          ]}
        >
          {() => (
            <div className="h-dvh">
              <ChainCanvas
                graph={SERIAL}
                selected={selected}
                onSelect={choose}
                freePan
                insetTop={64}
              />
            </div>
          )}
        </DockZones>
      </div>
      {page && (
        <RigSheet
          title={page.title}
          onClose={close}
          onDock={
            route === 'library' && !phone
              ? (side) => {
                  setLayout((current) => moveTool(current, 'library', side));
                  close();
                }
              : undefined
          }
        >
          {page.body}
        </RigSheet>
      )}
      <CommandSearch
        open={search}
        onOpenChange={find}
        groups={[
          {
            title: 'Screens',
            items: Object.entries(pages).map(([id, item]) => ({
              id,
              label: item.title,
              onChoose: () => go(id as Destination),
            })),
          },
        ]}
      />
    </AppShell>
  );
}

export const ReturnFromLibrary: StoryObj = { render: () => <ReturnToRig /> };
