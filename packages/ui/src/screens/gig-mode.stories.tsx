// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  CaretDown,
  CaretLeft,
  Check,
  Guitar,
  List,
  Metronome,
  SquaresFour,
} from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import './gig-mode.css';
import { Button } from '../components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '../components/ui/sheet';
import { FocusPresetList } from '../patterns/focus-preset-list';
import { Meter } from '../widgets/meter';

// Design fixtures only. All interaction stays in this story.
// Short playing cues adapted from the factory performance notes for this preview.
const atlas = [
  { title: 'Studio Clean', cue: 'Play clean chords under the band' },
  { title: 'Funk', cue: 'Mute quickly for a dry attack' },
  { title: 'Chime', cue: 'Let the high strings ring' },
  { title: 'Edge', cue: 'Dig in for combo breakup' },
  { title: 'Classic Rock', cue: 'Strum both stacks for crunch' },
  { title: 'Modern Rock', cue: 'Mute low strings for tighter riffs' },
  { title: 'Lead', cue: 'Hold the melody above the stack' },
  { title: 'Big Finish', cue: 'Let the final chord fill the hall' },
];
const bank = [
  {
    slot: '1A',
    name: 'Beefy Blues Stack',
    scenes: [
      { title: 'Glass Clean', cue: 'Neck or middle pickup · Let chords ring' },
      { title: 'Push', cue: 'Dig in to bring out the stack' },
      { title: 'Brutal', cue: 'Bridge pickup · Palm mute low strings' },
      { title: 'Wah Lead', cue: 'Parked wah · Sweep Position on bends' },
    ],
    opening: 0,
  },
  {
    slot: '1B',
    name: 'Velvet Hollow',
    scenes: [
      { title: 'Warm', cue: 'Play soft chords on the plain amp' },
      { title: 'Tremble', cue: 'Let slow tremolo carry the chords' },
      { title: 'Chop', cue: 'Mute between bright rhythm chops' },
      { title: 'Solo', cue: 'Pick out a single melody' },
    ],
    opening: 0,
  },
  {
    slot: '1C',
    name: 'Vocal Lead',
    scenes: [
      { title: 'Rhythm', cue: 'Play chords on the plain stack' },
      { title: 'Lead', cue: 'Hold the note for Sustain' },
      { title: 'Wah', cue: 'Bend into the parked wah' },
      { title: 'Thick', cue: 'Play single notes over the low octave' },
    ],
    opening: 1,
  },
  {
    slot: '1D',
    name: 'Punch Channel',
    scenes: [
      { title: 'Blue', cue: 'Vary pick pressure for dynamics' },
      { title: 'Green', cue: 'Accent the rhythm' },
      { title: 'Red', cue: 'Hold bends on the boosted channel' },
      { title: 'Chug', cue: 'Palm mute short low notes' },
    ],
    opening: 0,
  },
  {
    slot: '2A',
    name: 'Island Skank',
    scenes: [
      { title: 'Skank', cue: 'Cut each chord short' },
      { title: 'Echo', cue: 'Leave space for long repeats' },
      { title: 'Dub', cue: 'Stop playing and let the echo trail' },
      { title: 'Lead', cue: 'Pick a melody above the rhythm' },
    ],
    opening: 0,
  },
  {
    slot: '2B',
    name: 'Brass Lamp',
    scenes: [
      { title: 'Clean', cue: 'Play lightly on the clean amp' },
      { title: 'Bloom', cue: 'Strum full chords into both amps' },
      { title: 'Crunch', cue: 'Dig into the driven amp' },
      { title: 'Solo', cue: 'Play single notes over the band' },
    ],
    opening: 0,
  },
  {
    slot: '2C',
    name: 'Ringing Hollow',
    scenes: [
      { title: 'Ring', cue: 'Pick through the chord' },
      { title: 'Tremble', cue: 'Hold chords through the tremolo' },
      { title: 'Hollow', cue: 'Dig into the riff' },
      { title: 'Wash', cue: 'Leave room for the long echo' },
    ],
    opening: 0,
  },
  {
    slot: '2D',
    name: 'Brit Wall',
    scenes: [
      { title: 'Verse', cue: 'Play loose open chords' },
      { title: 'Wall', cue: 'Strum big chords hard' },
      { title: 'Lead', cue: 'Leave gaps for short tape echoes' },
      { title: 'Echo', cue: 'Play softly between repeats' },
    ],
    opening: 1,
  },
  {
    slot: '3A',
    name: 'Blue Hammer',
    scenes: [
      { title: 'Thick', cue: 'Roll back guitar volume to clean up' },
      { title: 'Blues', cue: 'Play bends on the warm combo' },
      { title: 'Brutal', cue: 'Palm mute for a tight attack' },
      { title: 'Lead', cue: 'Sweep Position · Let the echo answer' },
    ],
    opening: 0,
  },
  {
    slot: '3B',
    name: 'Southern Twin Leads',
    scenes: [
      { title: 'Rhythm', cue: 'Back off for rhythm chords' },
      { title: 'Lead', cue: 'Pick out the melody' },
      { title: 'Harmony', cue: 'Major third above · Check the key' },
      { title: 'Clean', cue: 'Ease back for clean chords' },
    ],
    opening: 0,
  },
  {
    slot: '3C',
    name: 'Flange And Wah Dirt',
    scenes: [
      { title: 'Riff', cue: 'Play the riff on the amp alone' },
      { title: 'Wah', cue: 'Half-open wah · Hold the bend' },
      { title: 'Swirl', cue: 'Let the wide chorus ring' },
      { title: 'Lead', cue: 'Leave space for the echo' },
    ],
    opening: 1,
  },
  {
    slot: '3D',
    name: 'Northern Lights',
    scenes: [
      { title: 'Ballad', cue: 'Let clean chords shimmer' },
      { title: 'Rock', cue: 'Pick bright rhythm figures' },
      { title: 'Lead', cue: 'Leave gaps for short echoes' },
      { title: 'Anthem', cue: 'Sustain chords into the hall' },
    ],
    opening: 0,
  },
  {
    slot: '4A',
    name: 'Tailgate Twang',
    scenes: [
      { title: 'Strum', cue: 'Strum lightly over the slapback' },
      { title: 'Slap', cue: 'Pick short single-note licks' },
      { title: 'Snarl', cue: 'Push the amp with a strong attack' },
      { title: 'Surf', cue: 'Hold notes through spring and tremolo' },
    ],
    opening: 0,
  },
  {
    slot: '4B',
    name: 'Glass House',
    scenes: [
      { title: 'Jangle', cue: 'Ring out open chords' },
      { title: 'Shiver', cue: 'Hold chords through tremolo' },
      { title: 'Dig', cue: 'Dig in for breakup' },
      { title: 'Echo', cue: 'Pick to the dotted repeat' },
    ],
    opening: 0,
  },
  {
    slot: '4C',
    name: 'Wide Open',
    scenes: [
      { title: 'Twang', cue: 'Pick near the bridge for twang' },
      { title: 'Slap', cue: 'Play short licks over slapback' },
      { title: 'Drive', cue: 'Dig in for gritty lead lines' },
      { title: 'Soft', cue: 'Play softly under the verse' },
    ],
    opening: 0,
  },
  {
    slot: '4D',
    name: 'Spring Tide',
    scenes: [
      { title: 'Ripple', cue: 'Use a light touch on clean chords' },
      { title: 'Wave', cue: 'Hold notes through fast tremolo' },
      { title: 'Crash', cue: 'Slide into the spring reverb' },
      { title: 'Calm', cue: 'Play quietly with less reverb' },
    ],
    opening: 0,
  },
  {
    slot: '5A',
    name: 'Open Chord Swagger',
    scenes: [
      { title: 'Riff', cue: 'Let open chords crunch' },
      { title: 'Chorus', cue: 'Hit the chorus harder' },
      { title: 'Solo', cue: 'Take the lead over the rhythm' },
      { title: 'Clean', cue: 'Roll back guitar volume' },
    ],
    opening: 0,
  },
  {
    slot: '5B',
    name: 'Throbbing Vibe Blues',
    scenes: [
      { title: 'Vibe', cue: 'Let chords pulse slowly' },
      { title: 'Fast', cue: 'Ride the faster pulse for the solo' },
      { title: 'Dry', cue: 'Pick a tight riff without vibe' },
      { title: 'Lead', cue: 'Hold the lead over slow pulses' },
    ],
    opening: 0,
  },
  {
    slot: '5C',
    name: 'Violet Fog',
    scenes: [
      { title: 'Stack', cue: 'Ease back on guitar volume' },
      { title: 'Fuzz', cue: 'Dig into the fuzz' },
      { title: 'Wah', cue: 'Mid-sweep wah · Bend slowly' },
      { title: 'Octave', cue: 'Play high single notes over the octave' },
    ],
    opening: 0,
  },
  {
    slot: '5D',
    name: 'Gated Fuzz Art Pop',
    scenes: [
      { title: 'Clean', cue: 'Play dry chords on the combo' },
      { title: 'Fuzz', cue: 'Stop each note sharply' },
      { title: 'Synth', cue: 'Play single notes over the low octave' },
      { title: 'Lead', cue: 'Leave gaps for the short echo' },
    ],
    opening: 0,
  },
  {
    slot: '6A',
    name: 'Studio Rack',
    scenes: [
      { title: 'Clean', cue: 'Pick clean rhythm chords' },
      { title: 'Wide', cue: 'Let ballad chords ring' },
      { title: 'Edge', cue: 'Dig into warm crunch' },
      { title: 'Lead', cue: 'Hold notes through compression' },
    ],
    opening: 0,
  },
  {
    slot: '6B',
    name: 'Desert Highway',
    scenes: [
      { title: 'Arpeggio', cue: 'Pick arpeggios through chorus' },
      { title: 'Strum', cue: 'Strum with lighter chorus' },
      { title: 'Solo', cue: 'Pause for the echo' },
      { title: 'Twins', cue: 'Play slow single-note melodies' },
    ],
    opening: 0,
  },
  {
    slot: '6C',
    name: 'Arena Voice',
    scenes: [
      { title: 'Chime', cue: 'Strum open chords' },
      { title: 'Drive', cue: 'Push the rhythm riff' },
      { title: 'Lead', cue: 'Sustain a high melody' },
      { title: 'Ballad', cue: 'Let chorus and hall fill the gaps' },
    ],
    opening: 0,
  },
  {
    slot: '6D',
    name: 'Shimmer Arena',
    scenes: [
      { title: 'Verse', cue: 'Pick lightly at breakup' },
      { title: 'Chorus', cue: 'Strum into heavy crunch' },
      { title: 'Lead', cue: 'Leave space for slow echoes' },
      { title: 'Ballad', cue: 'Hold wide chorus chords' },
    ],
    opening: 0,
  },
  {
    slot: '7A',
    name: 'Odd Meter Suite',
    scenes: [
      { title: 'Clean', cue: 'Pick clean chorused chords' },
      { title: 'Rhythm', cue: 'Mute tightly between accents' },
      { title: 'Lead', cue: 'Pick to the dotted echo' },
      { title: 'Solo', cue: 'Leave room for the long tail' },
    ],
    opening: 0,
  },
  {
    slot: '7B',
    name: 'Bloom Chorus Crunch',
    scenes: [
      { title: 'Verse', cue: 'Let the slow chorus move' },
      { title: 'Chorus', cue: 'Dig into the stack' },
      { title: 'Solo', cue: 'Pause between lead phrases' },
      { title: 'Blend', cue: 'Strum both amps for the final chorus' },
    ],
    opening: 0,
  },
  {
    slot: '7C',
    name: 'Dark Art Metal',
    scenes: [
      { title: 'Rhythm', cue: 'Mute between high-gain riffs' },
      { title: 'Lead', cue: 'Pick out a boosted melody' },
      { title: 'Flange', cue: 'Let the slow flange sweep' },
      { title: 'Space', cue: 'Let lead notes ring into reverb' },
    ],
    opening: 2,
  },
  {
    slot: '7D',
    name: 'Clear Skies',
    scenes: [
      { title: 'Wash', cue: 'Hold chords through the shimmer' },
      { title: 'Rhythm', cue: 'Pick tight low-string figures' },
      { title: 'Lead', cue: 'Leave gaps for the dotted echo' },
      { title: 'Sky', cue: 'Sustain the final chord' },
    ],
    opening: 0,
  },
  {
    slot: '8A',
    name: 'Sunday Hymn',
    scenes: [
      { title: 'Verse', cue: 'Pick softly into the short hall' },
      { title: 'Pulse', cue: 'Play against the dotted eighth' },
      { title: 'Swell', cue: 'Hold chords for the shimmer' },
      { title: 'Lift', cue: 'Lift the melody for the climax' },
    ],
    opening: 0,
  },
  {
    slot: '8B',
    name: 'Open Heavens',
    scenes: [
      { title: 'Rhythm', cue: 'Play tight clean rhythm' },
      { title: 'Dotted', cue: 'Pick against the dotted echo' },
      { title: 'Pad', cue: 'Let each chord swell in slowly' },
      { title: 'Lift', cue: 'Hold the high notes into the hall' },
    ],
    opening: 0,
  },
  {
    slot: '8C',
    name: 'Parade Echo',
    scenes: [
      { title: 'Parade', cue: 'Play short notes against the echo' },
      { title: 'Drone', cue: 'Hold notes through the slow filter' },
      { title: 'Pick', cue: 'Accent the dry pick attack' },
      { title: 'Spinning', cue: 'Dig into fuzz as the sweep speeds up' },
    ],
    opening: 0,
  },
  {
    slot: '8D',
    name: 'Wall Of Haze',
    scenes: [
      { title: 'Shimmer', cue: 'Leave room for the shimmer tail' },
      { title: 'Haze', cue: 'Let fuzz sustain the chord' },
      { title: 'Wall', cue: 'Strum once and let the tail build' },
      { title: 'Glide', cue: 'Bend chords with the slow vibrato' },
    ],
    opening: 0,
  },
];
const readings = [
  'DSP 58%',
  'Late 0',
  'XRUN 0',
  '48 kHz',
  '64 × 4',
  'CPU 54°C',
];

type Case =
  | 'Ready'
  | 'Partial bank'
  | 'Offline'
  | 'Library'
  | 'Set list'
  | 'Muted'
  | 'Chocolate Auto Scene'
  | 'No MIDI'
  | 'Long names';
type Props = { full: boolean; scenario: Case };

const library = [
  { id: 'atlas', name: 'All-Night Atlas', index: -1 },
  ...bank.map(({ slot, name }, index) => ({ id: slot, name, index })),
];
const setOrder = [1, 8, 0, 11];
const favourites = [-1, 0, 8];
type Source = 'Library' | 'Set list' | 'Favourites';
function GigPreview({
  full,
  scenario,
  openPicker = false,
}: Props & { openPicker?: boolean }) {
  const [source, setSource] = useState<Source | null>(
    openPicker ? 'Library' : null,
  );
  const [lastBank, setLastBank] = useState(0);
  const [atlasScene, setAtlasScene] = useState(0);
  const [inSet, setInSet] = useState(scenario === 'Set list');
  const [details, setDetails] = useState(full);
  const [current, setCurrent] = useState(scenario === 'Library' ? 0 : 2);
  // This fixture starts with a confirmed footswitch press. A touch does
  // not tell us which switch the controller has selected.
  const [footSelected, setFootSelected] = useState(
    scenario === 'Chocolate Auto Scene',
  );
  const [panel, setPanel] = useState('');
  const [notice, setNotice] = useState('');
  const [rig, setRig] = useState(scenario === 'Library' ? -1 : 0);
  const [page, setPage] = useState(0);
  const active = bank[rig];
  const offline = scenario === 'Offline';
  const partial = scenario === 'Partial bank';
  const outside = rig === -1;
  const position = setOrder.indexOf(rig);
  const list = inSet && position >= 0;
  const next = bank[setOrder[position + 1] ?? -1];
  const choices = active?.scenes ?? atlas;
  const name = outside
    ? 'All-Night Atlas'
    : scenario === 'Long names' && rig === 0
      ? 'Southern Twin Leads · Extended concert arrangement'
      : active?.name;
  const alert = offline
    ? 'Connection lost · Last known sound'
    : scenario === 'Muted'
      ? 'Output muted'
      : notice;
  const scene = choices[current];
  const waitingFor = (i: number) => partial && i >= 4 && i !== 12;
  function openBank() {
    setPage(Math.floor(lastBank / 4));
    setSource(null);
    setPanel('Gapless Bank');
  }
  function play(i: number, fromSet = false) {
    if (offline) return;
    setSource(null);
    setPanel('');
    if (waitingFor(i)) {
      setNotice(bank[i]?.slot + ' is waiting · Prepare it in Library');
      return;
    }
    setNotice('');
    setInSet(fromSet);
    if (i === rig) return;
    if (outside) setAtlasScene(current);
    if (i >= 0) setLastBank(i);
    setFootSelected(false);
    setRig(i);
    setCurrent(bank[i]?.opening ?? atlasScene);
  }
  const items =
    source === 'Set list'
      ? setOrder.map((i) => library[i + 1]!)
      : source === 'Favourites'
        ? library.filter((p) => favourites.includes(p.index))
        : library;
  if (panel)
    return (
      <section className="gig-study">
        <header>
          <button onClick={() => setPanel('')}>
            <CaretLeft />
            Back
          </button>
          <b>{panel}</b>
        </header>
        {panel === 'Gapless Bank' ? (
          <>
            <p>{partial ? '5' : '32'}/32 loaded</p>
            <header>
              <button onClick={() => setPage((page + 7) % 8)}>
                Previous page
              </button>
              <strong>{page + 1}/8</strong>
              <button onClick={() => setPage((page + 1) % 8)}>Next page</button>
            </header>
            <div className="gig-choices">
              {bank
                .slice(page * 4, page * 4 + 4)
                .map(({ name: title, slot }, index) => {
                  const i = page * 4 + index;
                  const waiting = waitingFor(i);
                  return (
                    <button
                      key={title}
                      disabled={offline}
                      onClick={() => play(i)}
                    >
                      {slot} · {title}
                      {waiting ? ' · Waiting' : ''}
                    </button>
                  );
                })}
            </div>
          </>
        ) : (
          <p>
            Preview of the Gig Mode navigation. Return to the playing screen to
            continue.
          </p>
        )}
      </section>
    );
  return (
    <section
      className="gig-study"
      data-scenes={choices.length}
      aria-label="Gig Mode"
    >
      <header>
        <button onClick={() => setPanel('Rig')}>
          <CaretLeft />
          Rig
        </button>
        <b>Gig Mode</b>
        <div role="group" aria-label="Display detail">
          {['Essentials', 'Full'].map((v, i) => (
            <button
              key={v}
              aria-pressed={details === Boolean(i)}
              onClick={() => setDetails(Boolean(i))}
            >
              {v}
            </button>
          ))}
        </div>
      </header>
      <div className="gig-preset">
        <button
          disabled={offline}
          aria-haspopup="dialog"
          onClick={() => setSource('Library')}
        >
          <span className="sr-only">Choose preset</span>
          <b>
            {outside
              ? 'Library'
              : list
                ? position + 1 + '/' + setOrder.length
                : active?.slot}
          </b>
          <span>{name}</span>
          <CaretDown aria-hidden="true" className="shrink-0" />
        </button>
        {alert ? (
          <strong role="status">{alert}</strong>
        ) : (
          <strong>{(partial ? '5' : '32') + '/32 loaded'}</strong>
        )}
      </div>

      <div className="gig-live">
        <div className="gig-cue">
          <b>Scene {'ABCDEFGH'[current]}</b>
          <h1>{scene?.title}</h1>
          <p aria-label="How to play it">{scene?.cue}</p>
          <div>
            <Guitar aria-hidden="true" /> Ibanez JIVA10{' '}
            {(rig === 0 || rig === 8) && ' · −1 semitone'}
          </div>
        </div>
        {details && (
          <div className="gig-info">
            <div className="grid gap-2">
              <Meter
                label="In"
                value={-12}
                size="sm"
                state={offline ? 'stale' : 'live'}
              />
              <Meter
                label="Out"
                value={scenario === 'Muted' ? -60 : -6}
                size="sm"
                state={offline ? 'stale' : 'live'}
              />
            </div>
            <div className="gig-facts">
              {readings.map((v) => (
                <span key={v}>{v}</span>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="gig-role">
        <span>
          {list
            ? next
              ? 'Next · ' + next.name
              : 'End of set'
            : outside
              ? '8 scenes'
              : 'A–D · Scenes'}
        </span>
        <span>
          {scenario === 'No MIDI'
            ? 'MIDI disconnected'
            : offline
              ? 'MIDI unknown'
              : footSelected
                ? 'Press C again for rigs'
                : 'MIDI connected'}
        </span>
      </div>
      <div className="gig-pads">
        {choices.map(({ title }, i) => (
          <button
            key={title}
            disabled={offline}
            aria-pressed={current === i}
            onClick={() => {
              setFootSelected(false);
              setCurrent(i);
              setNotice('');
            }}
          >
            <b>{'ABCDEFGH'[i]}</b>
            {title}
            {current === i && <Check aria-hidden="true" />}
          </button>
        ))}
      </div>
      <footer>
        <button onClick={openBank}>
          <SquaresFour />
          Gapless Bank
        </button>
        <button disabled={offline} onClick={() => setSource('Set list')}>
          <List />
          Set list
        </button>
        <button onClick={() => setPanel('Tuner')}>
          <Metronome />
          Tuner
        </button>
      </footer>
      {source && (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open) setSource(null);
          }}
        >
          <SheetContent
            onOpenChange={(open) => {
              if (!open) setSource(null);
            }}
          >
            <SheetHeader
              title="Choose preset"
              description={
                'Playing · ' +
                name +
                ' · ' +
                (partial ? '5' : '32') +
                '/32 loaded'
              }
            />
            <SheetBody>
              <div
                className="grid grid-cols-2 gap-2"
                role="group"
                aria-label="Preset source"
              >
                {(['Library', 'Favourites', 'Set list'] as const).map((tab) => (
                  <Button
                    key={tab}
                    variant={tab === source ? 'default' : 'outline'}
                    aria-pressed={tab === source}
                    onClick={() => setSource(tab)}
                  >
                    {tab}
                  </Button>
                ))}
                <Button variant="outline" onClick={openBank}>
                  Gapless Bank
                </Button>
              </div>
              <FocusPresetList
                key={source}
                presets={items}
                active={library[rig + 1]}
                choose={(item) => play(item.index, source === 'Set list')}
                detail={({ index, id }) =>
                  index === rig
                    ? 'Playing'
                    : index === -1
                      ? '8 scenes'
                      : id + (waitingFor(index) ? ' · Waiting' : ' · Ready')
                }
              />
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}
    </section>
  );
}
const meta = {
  title: 'Focus/Stage/Gig Mode',
  component: GigPreview,
  parameters: {
    layout: 'fullscreen',
    viewport: {
      options: {
        foldOpen: {
          name: 'Fold 4 open · 690',
          styles: { width: '690px', height: '829px' },
        },
      },
    },
  },
  args: { full: false, scenario: 'Ready' },
  argTypes: {
    scenario: {
      control: 'select',
      options: [
        'Ready',
        'Partial bank',
        'Offline',
        'Library',
        'Set list',
        'Muted',
        'Chocolate Auto Scene',
        'No MIDI',
        'Long names',
      ],
    },
  },
  render: (args) => (
    <GigPreview key={String(args.full) + args.scenario} {...args} />
  ),
} satisfies Meta<Props>;
export default meta;
type Story = StoryObj<typeof meta>;
const at = (value: string, isRotated = false, full = false): Story => ({
  globals: { viewport: { value, isRotated } },
  args: { full },
});
export const Responsive: Story = {};
export const ChoosePreset: Story = {
  render: (args) => <GigPreview {...args} openPicker />,
};
export const AtlasAndBack: Story = {
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(screen.getByRole('button', { name: 'Gapless Bank' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Previous page' }),
    );
    await userEvent.click(screen.getByRole('button', { name: /8A/ }));
    await userEvent.click(
      screen.getByRole('button', { name: /Choose preset.*Sunday Hymn/ }),
    );
    const picker = within(await body.findByRole('dialog'));
    await userEvent.type(picker.getByRole('searchbox'), 'atlas');
    await userEvent.click(
      picker.getByRole('button', { name: /All-Night Atlas/ }),
    );
    await userEvent.click(screen.getByRole('button', { name: /Big Finish/ }));
    await expect(
      screen.getByRole('heading', { name: 'Big Finish' }),
    ).toBeVisible();
    await expect(screen.getByText('32/32 loaded')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Gapless Bank' }));
    await userEvent.click(screen.getByRole('button', { name: /8B/ }));
    await expect(
      screen.getByRole('button', { name: /Open Heavens/ }),
    ).toBeVisible();
    await expect(screen.getByText('32/32 loaded')).toBeVisible();
  },
};
export const FoldPortrait = at('foldOpen');
export const FoldPortraitFull = at('foldOpen', false, true);
export const FoldLandscape = at('foldOpen', true);
export const FoldLandscapeFull = at('foldOpen', true, true);
export const IPhonePortrait = at('iphone16');
export const IPhonePortraitFull = at('iphone16', false, true);
export const IPhoneLandscape = at('iphone16', true);
export const IPhoneLandscapeFull = at('iphone16', true, true);
export const FoldCover = at('foldCover');
export const WideFold = at('foldInner');
export const IPhoneXR = at('iphoneXr');
export const SmallHeight: Story = {
  globals: { viewport: { value: 'foldCover', isRotated: true } },
  args: { full: true },
};
export const Night: Story = { globals: { display: 'stage' } };
export const Sunlight: Story = {
  globals: { display: 'sunlight' },
  args: { full: true },
};
export const Paper: Story = {
  globals: { display: 'epaper' },
  args: { full: true },
};
export const Offline: Story = { args: { scenario: 'Offline' } };
export const Atlas: Story = { args: { scenario: 'Library' } };
export const SceneChange: Story = {
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await userEvent.click(screen.getByRole('button', { name: /Glass Clean/ }));
    await expect(
      screen.getByRole('heading', { name: 'Glass Clean' }),
    ).toBeVisible();
    await expect(
      screen.getByText('Neck or middle pickup · Let chords ring'),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Gapless Bank' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Previous page' }),
    );
    await userEvent.click(screen.getByRole('button', { name: /8A/ }));
    await expect(screen.getByRole('heading', { name: 'Verse' })).toBeVisible();
    await expect(
      screen.getByText('Pick softly into the short hall'),
    ).toBeVisible();
    await expect(
      screen.getByRole('button', { name: /Sunday Hymn/ }),
    ).toBeVisible();
  },
};
export const ChocolateAutoScene: Story = {
  args: { scenario: 'Chocolate Auto Scene', full: true },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await expect(screen.getByText('Press C again for rigs')).toBeVisible();
  },
};
export const Song: Story = { args: { scenario: 'Set list' } };
export const LongName: Story = { args: { scenario: 'Long names', full: true } };
export const Muted: Story = { args: { scenario: 'Muted' } };
export const MissingMidi: Story = { args: { scenario: 'No MIDI' } };
export const Waiting: Story = {
  args: { scenario: 'Partial bank' },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await userEvent.click(screen.getByRole('button', { name: 'Full' }));
    await userEvent.click(screen.getByRole('button', { name: 'Gapless Bank' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Previous page' }),
    );
    await userEvent.click(screen.getByRole('button', { name: /8A/ }));
    await expect(screen.getByRole('status')).toHaveTextContent('8A is waiting');
    await expect(screen.getByRole('heading', { name: 'Brutal' })).toBeVisible();
  },
};

// The eight pads and the reconnect warning previously pushed the footer off screen.
const checkFit: Story['play'] = async ({ canvasElement }) => {
  const gig = within(canvasElement).getByRole('region', { name: 'Gig Mode' });
  await expect(gig.scrollWidth).toBeLessThanOrEqual(gig.clientWidth);
  await expect(gig.scrollHeight).toBeLessThanOrEqual(window.innerHeight);
  for (const button of within(gig).getAllByRole('button')) {
    await expect(button.offsetWidth).toBeGreaterThanOrEqual(44);
    await expect(button.offsetHeight).toBeGreaterThanOrEqual(44);
    await expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
  }
};
export const AtlasCoverFull: Story = {
  globals: { viewport: { value: 'foldCover', isRotated: false } },
  args: { scenario: 'Library', full: true },
  play: checkFit,
};
export const OfflineLandscapeFull: Story = {
  globals: { viewport: { value: 'foldCover', isRotated: true } },
  args: { scenario: 'Offline', full: true },
  play: checkFit,
};
