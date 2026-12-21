// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { FileText, MusicNote } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';

import { Button } from '../components/ui/button';
import { RigFocus } from '../focus/rig-workspace';
import { layoutOf } from '../lib/dock-layout';
import { parseSong } from '../lib/song';
import { useVerticalRig } from '../lib/use-media';
import { HARBOUR_LIGHTS_CHORDPRO } from '../screens/songs.fixtures';
import { SheetViewer } from '../widgets/sheet-viewer';
import type { TransportState } from '../widgets/transport';
import { BackingPanel } from './backing-panel';
import { DockSheet, type DockTool, DockZones } from './dock-zones';

export default {
  title: 'Focus/Experience/Docking',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

const song = parseSong(HARBOUR_LIGHTS_CHORDPRO, 'chordpro');
const track = {
  title: 'Harbour Lights',
  caption: '96 BPM · G · Simulated',
  duration: 212,
};

function Rehearsal() {
  const [layout, move] = useState(() =>
    layoutOf({ left: ['sheet'], right: ['player'] }),
  );
  const phone = useVerticalRig();
  const [open, show] = useState(false);
  const [tab, select] = useState('sheet');
  const [size, resize] = useState(2);
  const [state, setState] = useState<TransportState>('paused');
  const [position, seek] = useState(63);
  useEffect(() => {
    if (state !== 'playing') return;
    const timer = setInterval(
      () => seek((t) => (t + 1) % track.duration),
      1000,
    );
    return () => clearInterval(timer);
  }, [state]);
  const tools: DockTool[] = [
    {
      id: 'sheet',
      title: 'Sheet',
      icon: <FileText />,
      content: <SheetViewer song={song} size={size} onSize={resize} />,
    },
    {
      id: 'player',
      title: 'Player',
      icon: <MusicNote />,
      running: state === 'playing' ? 'Harbour Lights is playing' : undefined,
      content: (
        <BackingPanel
          track={track}
          state={state}
          position={position}
          onSeek={seek}
          onPlay={() => setState('playing')}
          onPause={() => setState('paused')}
          onStop={() => {
            setState('cued');
            seek(0);
          }}
        />
      ),
    },
  ];
  return (
    <div className="relative h-dvh">
      <DockZones
        focus
        tools={tools}
        layout={phone ? layoutOf({}) : layout}
        onLayout={move}
      >
        {({ bottom }) => (
          <>
            <RigFocus example="quiet" />
            {bottom && (
              <div className="absolute inset-x-0 bottom-24 z-20">{bottom}</div>
            )}
          </>
        )}
      </DockZones>
      {phone && (
        <>
          <Button
            variant="outline"
            className="absolute top-28 left-3 z-20 bg-card"
            onClick={() => show(true)}
          >
            Sheet &amp; player
          </Button>
          <DockSheet
            title={track.title}
            tools={tools}
            active={tab}
            onActive={select}
            open={open}
            onOpenChange={show}
          />
        </>
      )}
    </div>
  );
}

export const RehearsalOverRig: StoryObj = { render: () => <Rehearsal /> };
