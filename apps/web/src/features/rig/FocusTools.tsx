// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowLeft,
  BookOpen,
  ChartLine,
  Faders,
  FileText,
  Gear,
  Guitar,
  Headphones,
  List,
  ListNumbers,
  Metronome,
  MusicNote,
  MusicNotes,
  Pause,
  PianoKeys,
  Play,
  Plugs,
  Record,
  SlidersHorizontal,
  Stack,
  ToggleLeft,
  Waveform,
  WifiHigh,
} from '@phosphor-icons/react';
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTrigger,
} from '@oxidal/design-system/components/sheet';
import { SkeletonRows } from '@oxidal/design-system/components/states';
import { Eyebrow } from '@oxidal/design-system/components/text';
import {
  matchesRigPreferences,
  useAutoDiscard,
} from '@oxidal/design-system/lib/rig-preferences';
import { MetronomeButton } from '@oxidal/design-system/patterns/metronome';
import { LoadingScreen } from '@oxidal/design-system/patterns/skeletons';
import { CaptureArtworkSetting } from '@oxidal/design-system/widgets/capture-cover';

import type { RigControl, RigDocument } from '../../api';
import { setCommands } from '../../commandStore';
import { DryGuitarPicker } from '../../components/media/DryGuitarPicker';
import { MetronomeTool } from '../../components/media/MetronomeTool';
import { useSessionMedia } from '../../components/media/sessionMedia';
import {
  shown as shownSettings,
  useBeatClock,
  useMetronome,
} from '../../components/media/useMetronome';
import { useResource } from '../../resourceContext';
import { useTranspose } from '../../Transpose';
import { PlayerTime } from '../dock/AppDock';
import { requestTool, type ToolId } from '../dock/toolNavigation';
import { LibrarySearch } from '../library/LibrarySearch';
import { presetPitch } from './presetPitch';
import { RigPreferences, RigPreferencesButton } from './RigPreferences';
import type { RigViewProps } from './useMixedRigSession';

const ToolPanel = lazy(() => import('./FocusToolPanel'));
const groups = [
  [
    'Practice',
    [
      ['setlist', 'Set list', ListNumbers, 'Presets and songs'],
      ['player', 'Player', MusicNote, 'Backing tracks and loops'],
      ['sheet', 'Chord sheet', FileText, 'Current song'],
      ['stems', 'Stems', Faders, 'Live mix'],
      ['tempo', 'Metronome', Metronome, 'Click and tempo'],
      ['transpose', 'Transpose', MusicNotes, 'Global guitar pitch'],
      ['tuner', 'Tuner', Waveform, 'Pitch'],
      ['venue', 'Venue EQ', SlidersHorizontal, 'Whole mix'],
    ],
  ],
  [
    'Library',
    [
      ['tone3000', 'TONE3000', Stack, 'Captures and IRs'],
      ['backing', 'Backing tracks', MusicNote, 'Import and split'],
      ['split', 'Song splitter', Faders, 'Stem mixes'],
      ['songbook', 'Songbook', BookOpen, 'Chords and lyrics'],
      ['record', 'DI and reamps', Record, 'Record and replay'],
      ['library', 'Library', Stack, 'Presets and versions'],
    ],
  ],
  [
    'Rig and device',
    [
      ['guitars', 'Guitars', Guitar, 'Profiles and Even Out'],
      ['levels', 'Soundcheck', ChartLine, 'Levels and diagnostics'],
      ['audio', 'Audio settings', Headphones, 'Interface and buffer'],
      ['nam', 'NAM engine', Waveform, 'Defaults'],
      ['effects', 'Installed effects', Plugs, 'LV2 plugins'],
      ['midi', 'MIDI', PianoKeys, 'Controller setup'],
      ['network', 'Network', WifiHigh, 'Wi-Fi'],
      ['accounts', 'TONE3000 account', Stack, 'Sign in'],
      ['settings', 'All settings', Gear, 'Display, storage and power'],
      [
        'preferences',
        'Rig preferences',
        ToggleLeft,
        'Switching, spillover, labels and artwork',
      ],
    ],
  ],
] as const;
type Tool = (typeof groups)[number][1][number][0];
export type Panel = Exclude<Tool, ToolId | 'library' | 'settings'>;
const dock = (id: Tool): id is ToolId =>
  id === 'player' ||
  id === 'stems' ||
  id === 'sheet' ||
  id === 'setlist' ||
  id === 'tuner' ||
  id === 'venue';
const artwork = 'block pictures artwork capture photos drawings';

/** The tools first, two to a row. Search also finds what a page holds. */
export function ToolsList({
  query,
  choose,
}: {
  query: string;
  choose: (tool: Tool) => void;
}) {
  const match = query.trim().toLowerCase();
  const visible = groups
    .map(([title, items]) => ({
      title,
      items: items.filter(
        ([id, name, , hint]) =>
          (name + ' ' + hint + ' ' + title).toLowerCase().includes(match) ||
          (id === 'preferences' &&
            (matchesRigPreferences(match) || artwork.includes(match))),
      ),
    }))
    .filter((g) => g.items.length);
  if (!visible.length)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        No matching tools.
      </p>
    );
  return (
    <>
      {visible.map(({ title, items }) => (
        <section key={title} className="grid gap-1">
          <Eyebrow>{title}</Eyebrow>
          <div className="grid grid-cols-2 gap-x-2">
            {items.map(([id, name, Icon, hint]) => (
              <Button
                className="h-auto min-h-touch min-w-0 justify-start gap-2 px-2 text-left whitespace-normal"
                variant="ghost"
                key={id}
                aria-label={name}
                title={hint}
                onClick={() => choose(id)}
              >
                <Icon aria-hidden="true" />
                {id === 'tone3000' ? (
                  <img
                    src="/brand/credits/tone3000.svg"
                    alt="TONE3000"
                    className="h-4 w-auto"
                  />
                ) : (
                  <span className="min-w-0">{name}</span>
                )}
              </Button>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

// Browsing a tool keeps the rig mounted. Docked tools still use AppDock's
// single player, chart, set list and tuner. See docs/interface.md.
export type ToolRig = Pick<RigViewProps['rig'], 'connected' | 'choose'>;
export function FocusTools({
  rig,
  host,
  controls,
}: {
  rig: ToolRig;
  host?: RigDocument['manifest']['oxidal'];
  controls?: readonly RigControl[];
}) {
  const shift = useTranspose();
  const discard = useAutoDiscard();
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [query, setQuery] = useState('');
  const list = useRef<HTMLInputElement>(null);
  const media = useSessionMedia();
  const { player, shown, pending, send } = media;
  const playing = shown === 'playing' || shown === 'stalled';
  const track = player?.track;
  const tempo = useResource()?.tempo;
  const metronome = useMetronome();
  const clock = useBeatClock(
    metronome.status,
    metronome.statusAt,
    metronome.statusAge,
  );
  const change = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setPanel(null);
      setQuery('');
    }
  };
  const choose = (id: Tool) => {
    if (dock(id)) {
      change(false);
      requestTool(id);
    } else if (id === 'library' || id === 'settings') {
      change(false);
      window.location.hash = id;
    } else setPanel(id);
  };
  useEffect(() => {
    const mediaTools = groups
      .flatMap(([, items]) => [...items])
      .filter(([id]) =>
        // Venue EQ docks like the media tools, so Search can open it too.
        [
          'backing',
          'sheet',
          'songbook',
          'player',
          'stems',
          'setlist',
          'venue',
        ].includes(id),
      );
    setCommands(
      'focus-media',
      mediaTools.map(([id, label, , hint]) => ({
        id: 'focus:' + id,
        group: 'Practice and media',
        label,
        hint,
        keywords: hint,
        run: () => {
          if (dock(id)) requestTool(id);
          else if (id === 'backing' || id === 'songbook') {
            setPanel(id);
            setOpen(true);
          }
        },
      })),
    );
    return () => setCommands('focus-media', null);
  }, []);
  const title = groups
    .flatMap(([, items]) => [...items])
    .find(([id]) => id === panel)?.[1];
  const back = () => {
    setPanel(null);
    requestAnimationFrame(() => list.current?.focus());
  };
  let content: ReactNode;
  if (panel === 'tempo') content = <MetronomeTool />;
  else if (panel === 'preferences')
    content = (
      <>
        <RigPreferences />
        {/* A menu row elsewhere: line it up with this page's edge. */}
        <div className="-mx-2">
          <CaptureArtworkSetting />
        </div>
      </>
    );
  else if (panel === 'transpose')
    content = (
      <>
        {shift.panel}
        <p className="mt-3 text-sm">
          {presetPitch(host, controls ?? [], shift.semitones)}
        </p>
      </>
    );
  else if (panel)
    content = (
      <Suspense
        fallback={
          <LoadingScreen
            label={'Opening ' + title}
            skeleton={<SkeletonRows rows={6} />}
          />
        }
      >
        <ToolPanel
          key={panel}
          panel={panel}
          rig={rig}
          choose={choose}
          close={() => change(false)}
        />
      </Suspense>
    );
  else
    content = (
      <>
        <LibrarySearch
          label="Find a tool"
          placeholder="Search tools and settings"
          value={query}
          onChange={setQuery}
          clearLabel="Clear search"
          inputRef={list}
        />
        <ToolsList query={query} choose={choose} />
      </>
    );
  return (
    <>
      <Sheet open={open} onOpenChange={change}>
        <SheetTrigger asChild>
          <Button
            variant="ghost"
            aria-label="Tools"
            title={discard ? 'Tools · Auto-discard on' : 'Tools'}
            className="focus-tools"
            data-auto-discard={discard || undefined}
          >
            <List />
            <span>Tools</span>
            {shift.active && <b className="focus-shift">{shift.label}</b>}
          </Button>
        </SheetTrigger>
        <SheetContent
          onOpenChange={change}
          className={
            panel &&
            panel !== 'tempo' &&
            panel !== 'preferences' &&
            panel !== 'transpose'
              ? 'md:w-[min(50rem,88vw)]'
              : ''
          }
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            // With a mouse, start in search so typing finds a tool at once.
            // A touch screen keeps the list visible instead of a keyboard.
            if (panel || !window.matchMedia?.('(pointer: fine)').matches)
              return;
            event.preventDefault();
            list.current?.focus();
          }}
        >
          <SheetHeader
            title={title ?? 'Tools'}
            closeLabel="Close tools"
            actions={
              panel && (
                <Button variant="ghost" onClick={back}>
                  <ArrowLeft />
                  Tools
                </Button>
              )
            }
          />
          <SheetBody
            key={panel ?? 'tools'}
            className="min-w-0 overflow-x-hidden"
          >
            {content}
          </SheetBody>
        </SheetContent>
      </Sheet>
      <div className="focus-preferences">
        <RigPreferencesButton />
      </div>
      <div className="focus-rehearsal">
        {track && shown !== 'empty' && shown !== 'unavailable' && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={playing ? 'Pause backing' : 'Play backing'}
            disabled={!rig.connected || pending}
            onClick={() =>
              void send({ kind: playing ? 'pause' : 'play' }, track.id)
            }
          >
            {playing ? <Pause weight="fill" /> : <Play weight="fill" />}
          </Button>
        )}
        <Button
          variant="ghost"
          aria-label="Player and stems"
          title={track?.title ?? 'Player and stems'}
          onClick={() => requestTool('player')}
        >
          <MusicNote />
          {track ? <PlayerTime /> : 'Player'}
        </Button>
        <DryGuitarPicker
          connected={rig.connected}
          onOpenAll={() => {
            setPanel('record');
            setOpen(true);
          }}
        />
        <MetronomeButton
          running={metronome.state?.on ?? false}
          bpm={
            (metronome.state?.settings.bpm_tenths ??
              (tempo ? tempo.bpm * 10 : 1200)) / 10
          }
          beat={clock.beat}
          accents={
            metronome.settings
              ? shownSettings(metronome.settings).accents
              : ['strong', 'normal', 'normal', 'normal']
          }
          onToggle={() =>
            void metronome.send(
              metronome.state?.on
                ? { kind: 'stop' }
                : { kind: 'start', count_in: false },
            )
          }
          onOpen={() => {
            setPanel('tempo');
            setOpen(true);
          }}
        />
        <Button
          variant={shift.active ? 'default' : 'ghost'}
          aria-label={'Transpose ' + shift.label}
          title="Transpose guitar"
          onClick={() => {
            setPanel('transpose');
            setOpen(true);
          }}
        >
          <MusicNotes />
          {shift.active ? shift.label : <span data-word="">Transpose</span>}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Chord sheet"
          title="Chord sheet"
          onClick={() => requestTool('sheet')}
        >
          <BookOpen />
        </Button>
      </div>
    </>
  );
}
