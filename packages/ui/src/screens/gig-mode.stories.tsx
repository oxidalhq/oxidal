// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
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

// Design fixtures only. All interaction stays in this story.
const cues = [
  ['Glass Clean', 'Neck pickup · Let chords ring'],
  ['Push', 'Dig in for more drive'],
  ['Brutal', 'Bridge pickup · Palm mute'],
  ['Wah Lead', 'Sweep wah · Hold the last note'],
] as const;
const atlas = [
  'Studio Clean',
  'Funk',
  'Chime',
  'Edge',
  'Classic Rock',
  'Modern Rock',
  'Lead',
  'Big Finish',
];
const bank = [
  {
    slot: '1A',
    name: 'Beefy Blues Stack',
    scenes: ['Glass Clean', 'Push', 'Brutal', 'Wah Lead'],
    opening: 0,
  },
  {
    slot: '1B',
    name: 'Velvet Hollow',
    scenes: ['Warm', 'Tremble', 'Chop', 'Solo'],
    opening: 0,
  },
  {
    slot: '1C',
    name: 'Vocal Lead',
    scenes: ['Rhythm', 'Lead', 'Wah', 'Thick'],
    opening: 1,
  },
  {
    slot: '1D',
    name: 'Punch Channel',
    scenes: ['Blue', 'Green', 'Red', 'Chug'],
    opening: 0,
  },
  {
    slot: '2A',
    name: 'Island Skank',
    scenes: ['Skank', 'Echo', 'Dub', 'Lead'],
    opening: 0,
  },
  {
    slot: '2B',
    name: 'Brass Lamp',
    scenes: ['Clean', 'Bloom', 'Crunch', 'Solo'],
    opening: 0,
  },
  {
    slot: '2C',
    name: 'Ringing Hollow',
    scenes: ['Ring', 'Tremble', 'Hollow', 'Wash'],
    opening: 0,
  },
  {
    slot: '2D',
    name: 'Brit Wall',
    scenes: ['Verse', 'Wall', 'Lead', 'Echo'],
    opening: 1,
  },
  {
    slot: '3A',
    name: 'Blue Hammer',
    scenes: ['Thick', 'Blues', 'Brutal', 'Lead'],
    opening: 0,
  },
  {
    slot: '3B',
    name: 'Southern Twin Leads',
    scenes: ['Rhythm', 'Lead', 'Harmony', 'Clean'],
    opening: 0,
  },
  {
    slot: '3C',
    name: 'Flange And Wah Dirt',
    scenes: ['Riff', 'Wah', 'Swirl', 'Lead'],
    opening: 1,
  },
  {
    slot: '3D',
    name: 'Northern Lights',
    scenes: ['Ballad', 'Rock', 'Lead', 'Anthem'],
    opening: 0,
  },
  {
    slot: '4A',
    name: 'Tailgate Twang',
    scenes: ['Strum', 'Slap', 'Snarl', 'Surf'],
    opening: 0,
  },
  {
    slot: '4B',
    name: 'Glass House',
    scenes: ['Jangle', 'Shiver', 'Dig', 'Echo'],
    opening: 0,
  },
  {
    slot: '4C',
    name: 'Wide Open',
    scenes: ['Twang', 'Slap', 'Drive', 'Soft'],
    opening: 0,
  },
  {
    slot: '4D',
    name: 'Spring Tide',
    scenes: ['Ripple', 'Wave', 'Crash', 'Calm'],
    opening: 0,
  },
  {
    slot: '5A',
    name: 'Open Chord Swagger',
    scenes: ['Riff', 'Chorus', 'Solo', 'Clean'],
    opening: 0,
  },
  {
    slot: '5B',
    name: 'Throbbing Vibe Blues',
    scenes: ['Vibe', 'Fast', 'Dry', 'Lead'],
    opening: 0,
  },
  {
    slot: '5C',
    name: 'Violet Fog',
    scenes: ['Stack', 'Fuzz', 'Wah', 'Octave'],
    opening: 0,
  },
  {
    slot: '5D',
    name: 'Gated Fuzz Art Pop',
    scenes: ['Clean', 'Fuzz', 'Synth', 'Lead'],
    opening: 0,
  },
  {
    slot: '6A',
    name: 'Studio Rack',
    scenes: ['Clean', 'Wide', 'Edge', 'Lead'],
    opening: 0,
  },
  {
    slot: '6B',
    name: 'Desert Highway',
    scenes: ['Arpeggio', 'Strum', 'Solo', 'Twins'],
    opening: 0,
  },
  {
    slot: '6C',
    name: 'Arena Voice',
    scenes: ['Chime', 'Drive', 'Lead', 'Ballad'],
    opening: 0,
  },
  {
    slot: '6D',
    name: 'Shimmer Arena',
    scenes: ['Verse', 'Chorus', 'Lead', 'Ballad'],
    opening: 0,
  },
  {
    slot: '7A',
    name: 'Odd Meter Suite',
    scenes: ['Clean', 'Rhythm', 'Lead', 'Solo'],
    opening: 0,
  },
  {
    slot: '7B',
    name: 'Bloom Chorus Crunch',
    scenes: ['Verse', 'Chorus', 'Solo', 'Blend'],
    opening: 0,
  },
  {
    slot: '7C',
    name: 'Dark Art Metal',
    scenes: ['Rhythm', 'Lead', 'Flange', 'Space'],
    opening: 2,
  },
  {
    slot: '7D',
    name: 'Clear Skies',
    scenes: ['Wash', 'Rhythm', 'Lead', 'Sky'],
    opening: 0,
  },
  {
    slot: '8A',
    name: 'Sunday Hymn',
    scenes: ['Verse', 'Pulse', 'Swell', 'Lift'],
    opening: 0,
  },
  {
    slot: '8B',
    name: 'Open Heavens',
    scenes: ['Rhythm', 'Dotted', 'Pad', 'Lift'],
    opening: 0,
  },
  {
    slot: '8C',
    name: 'Parade Echo',
    scenes: ['Parade', 'Drone', 'Pick', 'Spinning'],
    opening: 0,
  },
  {
    slot: '8D',
    name: 'Wall Of Haze',
    scenes: ['Shimmer', 'Haze', 'Wall', 'Glide'],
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
  | 'No MIDI'
  | 'Long names';
type Props = { full: boolean; scenario: Case };

function GigPreview({ full, scenario }: Props) {
  const [details, setDetails] = useState(full);
  const [current, setCurrent] = useState(scenario === 'Library' ? 0 : 2);
  const [panel, setPanel] = useState('');
  const [notice, setNotice] = useState('');
  const [rig, setRig] = useState(scenario === 'Library' ? -1 : 0);
  const [page, setPage] = useState(0);
  const active = bank[rig];
  const offline = scenario === 'Offline';
  const partial = scenario === 'Partial bank';
  const outside = rig === -1;
  const list = scenario === 'Set list' && rig === 0;
  const choices = active?.scenes ?? atlas;
  const name = outside
    ? 'All-Night Atlas'
    : scenario === 'Long names'
      ? 'Southern Twin Leads · Extended concert arrangement'
      : active?.name;
  const alert = offline
    ? 'Connection lost · Last known sound'
    : scenario === 'Muted'
      ? 'Output muted'
      : notice;
  const cue = outside
    ? 'Choose a scene'
    : list
      ? 'Next · Northern Lights'
      : rig === 0
        ? cues[current]?.[1]
        : undefined;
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
                .map(({ name: title, slot, opening }, index) => {
                  const i = page * 4 + index;
                  const waiting = partial && i >= 4 && i !== 12;
                  return (
                    <button
                      key={title}
                      disabled={offline}
                      onClick={() => {
                        setPanel('');
                        if (waiting) {
                          setNotice(
                            slot + ' is waiting · Prepare it in Library',
                          );
                          return;
                        }
                        setRig(i);
                        setNotice('');
                        setCurrent(opening);
                      }}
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
          onClick={() => {
            setPage(Math.max(0, Math.floor(rig / 4)));
            setPanel('Gapless Bank');
          }}
        >
          <b>{outside ? 'Library' : list ? '03/12' : active?.slot}</b>
          <span>{name}</span>
        </button>
        {alert ? (
          <strong role="status">{alert}</strong>
        ) : (
          <strong>{(partial ? '5' : '32') + '/32 loaded'}</strong>
        )}
      </div>

      <div className="gig-live">
        <div className="gig-cue">
          <svg
            aria-hidden="true"
            viewBox="0 0 700 310"
            preserveAspectRatio="none"
          >
            {Array.from({ length: 24 }, (_, i) => (
              <path
                key={i}
                d={`M-5 ${92 + i * 5} C115 ${-85 + i * 12} 112 ${415 - i * 5} 282 155 S490 ${-70 + i * 6} 590 ${143 + i * 2} Q640 ${250 - i * 6} 710 ${181 - i * 4}`}
              />
            ))}
          </svg>
          <b>Scene {'ABCDEFGH'[current]}</b>
          <h1>{choices[current]}</h1>
          {cue && <p>{cue}</p>}
          <div>
            <Guitar aria-hidden="true" /> Ibanez JIVA10{' '}
            {(rig === 0 || rig === 8) && ' · −1 semitone'}
          </div>
        </div>
        {details && (
          <div className="gig-info">
            <div>
              {['In', 'Out'].map((k, i) => (
                <div className="gig-meter" key={k}>
                  {k}
                  <meter
                    min={-60}
                    max={0}
                    value={i ? -6 : -12}
                    aria-label={k}
                  />
                  {i ? '−6' : '−12'}
                </div>
              ))}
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
        <span>{outside ? '8 scenes' : 'A–D · Scenes'}</span>
        <span>
          {scenario === 'No MIDI'
            ? 'MIDI disconnected'
            : offline
              ? 'MIDI unknown'
              : 'MIDI connected'}
        </span>
      </div>
      <div className="gig-pads">
        {choices.map((title, i) => (
          <button
            key={title}
            disabled={offline}
            aria-pressed={current === i}
            onClick={() => {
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
        <button
          onClick={() => {
            setPage(Math.max(0, Math.floor(rig / 4)));
            setPanel('Gapless Bank');
          }}
        >
          <SquaresFour />
          Gapless Bank
        </button>
        <button onClick={() => setPanel('Set list')}>
          <List />
          Set list
        </button>
        <button onClick={() => setPanel('Tuner')}>
          <Metronome />
          Tuner
        </button>
      </footer>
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
    await userEvent.click(screen.getByRole('button', { name: 'Gapless Bank' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Previous page' }),
    );
    await userEvent.click(screen.getByRole('button', { name: /8A/ }));
    await expect(screen.getByRole('heading', { name: 'Verse' })).toBeVisible();
    await expect(
      screen.getByRole('button', { name: /Sunday Hymn/ }),
    ).toBeVisible();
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
