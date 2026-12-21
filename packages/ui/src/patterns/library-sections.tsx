// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  Faders,
  ListNumbers,
  Microphone,
  MusicNotes,
  Notebook,
  SquaresFour,
  Stack,
  User,
  Waveform,
} from '@phosphor-icons/react';

import type { Section } from './workspace';

export const LIBRARY_SECTIONS = [
  {
    id: 'mine',
    description:
      'Your presets. Play one, keep versions of it for different rooms, and add it to a set list.',
    label: 'Mine',
    icon: <User />,
  },
  {
    id: 'oxidal',
    description:
      'Finished sounds that come with Oxidal. Try one, then save a copy to Mine to change it.',
    label: 'Oxidal sounds',
    icon: <Stack />,
  },
  {
    id: 'tone3000',
    description:
      'Search TONE3000, hear a tone through your rig and keep the ones you like. Each tone shows its creator and licence.',
    label: 'TONE3000',
    icon: <Waveform />,
  },
  {
    id: 'gapless',
    description:
      'Prepare rigs for gapless switching. Choose their order, starting scenes and fades.',
    label: 'Gapless Bank',
    icon: <SquaresFour />,
  },
  {
    id: 'setlist',
    description:
      'The songs of a gig, in order. Each entry names a preset, a scene and a backing track; a footswitch steps through them.',
    label: 'Set list',
    icon: <ListNumbers />,
  },
  {
    id: 'tones',
    description:
      'NAM captures and cab IRs on this device: your own files and the tones you kept from TONE3000.',
    label: 'Tones and IRs',
    icon: <Waveform />,
  },
  {
    id: 'backing',
    description:
      'Tracks to play along with. A track can be split into stems, slowed down, looped and linked to a preset.',
    label: 'Backing tracks',
    icon: <MusicNotes />,
  },
  {
    id: 'stems',
    description:
      'Songs split into instruments. Mute your own part, save the mix and use it as a backing track.',
    label: 'Stems',
    icon: <Faders />,
  },
  {
    id: 'di',
    description:
      'Dry recordings of your guitar. Play one back through any preset to compare tones without playing again.',
    label: 'DI and reamps',
    icon: <Microphone />,
  },
  {
    id: 'songbook',
    description:
      'Chord sheets and lyrics for your songs. A sheet can follow its backing track on stage.',
    label: 'Songbook',
    icon: <Notebook />,
  },
] as const satisfies readonly Section[];
