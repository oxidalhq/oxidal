// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { AudioSettings } from '../../AudioSettings';
import { BackingTracks } from '../../components/media/BackingTracks';
import { DiReamps } from '../../components/media/DiReamps';
import { StemSongs } from '../../components/media/StemSongs';
import { EngineSettings } from '../../EngineSettings';
import { GuitarSettings } from '../../GuitarSettings';
import { InstalledEffects } from '../../InstalledEffects';
import { MidiSettings } from '../../MidiSettings';
import { NativeDefaults } from '../../NativeDefaults';
import { NetworkSettings } from '../../NetworkSettings';
import { SoundCheck } from '../../SoundCheck';
import { Tone3000Account } from '../../Tone3000Account';
import { Songbook } from '../library/Songbook';
import { Tone3000Browser } from '../library/Tone3000Browser';
import type { Panel, ToolRig } from './FocusTools';

// Only the visible tool mounts. Controls and confirmations stay with the
// same components used by Settings, Levels and Library.
export default function FocusToolPanel({
  panel,
  rig,
  choose,
  close,
}: {
  panel: Exclude<Panel, 'tempo' | 'preferences' | 'transpose'>;
  rig: ToolRig;
  choose: (id: Panel | 'library') => void;
  close: () => void;
}) {
  const { connected } = rig;
  switch (panel) {
    case 'tone3000':
      return (
        <Tone3000Browser
          connected={connected}
          onSignIn={() => choose('accounts')}
          onOpenRig={close}
          onPlay={async (id, owned) => {
            close();
            await rig.choose({
              kind: 'tone3000',
              id,
              owned,
              name: 'TONE3000 capture',
              origin: owned ? 'mine' : 'tone3000',
            });
          }}
        />
      );
    case 'accounts':
      return <Tone3000Account connected={connected} />;
    case 'songbook':
      return <Songbook connected={connected} onOpenRig={close} />;
    case 'split':
      return <StemSongs connected={connected} />;
    case 'record':
      return <DiReamps connected={connected} />;
    case 'backing':
      return <BackingTracks connected={connected} />;
    case 'guitars':
      return <GuitarSettings />;
    case 'levels':
      return (
        <SoundCheck
          embedded
          connected={connected}
          displayMode={document.documentElement.dataset.display ?? 'default'}
          onAudioSetup={() => choose('audio')}
          onGuitars={() => choose('guitars')}
          onLibrary={() => choose('library')}
        />
      );
    case 'audio':
      return <AudioSettings connected={connected} />;
    case 'nam':
      return (
        <>
          <EngineSettings connected={connected} />
          <NativeDefaults connected={connected} />
        </>
      );
    case 'effects':
      return <InstalledEffects connected={connected} />;
    case 'network':
      return <NetworkSettings connected={connected} />;
    case 'midi':
      return <MidiSettings connected={connected} />;
  }
}
