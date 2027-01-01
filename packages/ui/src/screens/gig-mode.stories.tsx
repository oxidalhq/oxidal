// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { FullscreenContext } from '../lib/fullscreen';
import { ScreenAwakeContext, type WakeStatus } from '../lib/screen-awake';
import { atlas, bank } from '../patterns/gig-guides';
import { GigMode } from '../patterns/gig-mode';
import { LevelSteps } from '../patterns/gig-sound';
import { heavyRigNotice, heavyRigTrouble } from '../patterns/heavy-rig';
import { SceneNote } from '../patterns/scene-note';
import { useWakePreview } from '../patterns/screen-awake.demo';
import { VenueEq } from '../widgets/venue-eq';
import { VENUE_PROFILES } from '../widgets/venue-eq.data';

const readings = [
  'DSP 58%',
  'Late 0',
  'XRUN 0',
  '48 kHz',
  '64 × 4',
  'CPU 54°C',
];

type Case =
  | 'Scene note'
  | 'Ready'
  | 'Partial bank'
  | 'Offline'
  | 'Library'
  | 'Set list'
  | 'Song outside the bank'
  | 'Muted'
  | 'Too heavy'
  | 'Chocolate Auto Scene'
  | 'Floor view'
  | 'No MIDI'
  | 'No scenes'
  | 'Six scenes'
  | 'Twelve scenes'
  | 'Long names';
type Props = { full: boolean; scenario: Case; wake?: WakeStatus };

const library = [
  { id: 'atlas', name: 'All-Night Atlas', index: -1 },
  ...bank.map(({ slot, name }, index) => ({ id: slot, name, index })),
];
const setOrder = [1, 8, 0, 11];
const show = [
  ...atlas,
  { title: 'Intro Swell', cue: 'Roll the volume in slowly' },
  { title: 'Verse', cue: 'Pick lightly near the neck' },
  { title: 'Breakdown', cue: 'Leave space for the vocal' },
  { title: 'Last Chorus', cue: 'Everything open' },
];
const favourites = [-1, 0, 8];
function GigPreview({
  full,
  scenario,
  openPicker = false,
  wake,
}: Props & { openPicker?: boolean }) {
  const [note, setNote] = useState<string>();
  const [editing, setEditing] = useState(scenario === 'Scene note');
  const awake = useWakePreview(true, wake);
  const [whole, setWhole] = useState(false);
  const [atlasScene, setAtlasScene] = useState(0);
  const [inSet, setInSet] = useState(scenario === 'Set list');
  const [details, setDetails] = useState(full);
  const floor = scenario === 'Floor view';
  const [current, setCurrent] = useState(
    scenario === 'Library' ? 0 : floor ? 3 : 2,
  );
  // This fixture starts with a confirmed footswitch press. A touch does
  // not tell us which switch the controller has selected.
  const [footSelected, setFootSelected] = useState(
    scenario === 'Chocolate Auto Scene' || floor,
  );
  const [panel, setPanel] = useState('');
  const [notice, setNotice] = useState('');
  const [muted, setMuted] = useState(scenario === 'Muted');
  const [heavy, setHeavy] = useState(scenario === 'Too heavy');
  const [track, setTrack] = useState<'waiting' | 'cued' | 'playing'>('waiting');
  const [master, setMaster] = useState(-6);
  const [rig, setRig] = useState(scenario === 'Library' ? -1 : floor ? 24 : 0);

  const active = bank[rig];
  const offline = scenario === 'Offline';
  const partial =
    scenario === 'Partial bank' || scenario === 'Song outside the bank';
  const outside = rig === -1;
  const position = setOrder.indexOf(rig);
  const list = inSet && position >= 0;
  const next = bank[setOrder[position + 1] ?? -1];
  const choices =
    scenario === 'Six scenes'
      ? atlas.slice(0, 6)
      : scenario === 'Twelve scenes'
        ? show
        : (active?.scenes ?? atlas);
  const name = outside
    ? 'All-Night Atlas'
    : scenario === 'Long names' && rig === 0
      ? 'Southern Twin Leads · Extended concert arrangement'
      : active?.name;
  const waitingFor = (i: number) => partial && i >= 4 && i !== 12;
  function play(i: number, fromSet = false) {
    if (offline) return;

    setPanel('');
    if (waitingFor(i) && fromSet) {
      setNotice('Loading ' + bank[i]!.name + '…');
      return;
    }
    if (waitingFor(i)) {
      setNotice(bank[i]?.slot + ' is waiting · Prepare it in Library');
      return;
    }
    setNotice('');
    setInSet(fromSet);
    if (i === rig) return;
    if (outside) setAtlasScene(current);

    setFootSelected(false);
    setRig(i);
    setCurrent(bank[i]?.opening ?? atlasScene);
  }

  if (panel)
    return (
      <section className="gig-study">
        <header>
          <button onClick={() => setPanel('')}>Back</button>
          <b>{panel}</b>
        </header>
      </section>
    );
  const presets = library.map((p) => ({
    ...p,
    detail:
      p.index < 0
        ? '8 scenes'
        : p.id + (waitingFor(p.index) ? ' · Not loaded' : ' · Ready'),
  }));
  return (
    <ScreenAwakeContext.Provider value={awake}>
      {editing && (
        <SceneNote
          name="Brutal"
          factory={bank[0]!.scenes[2]!.cue}
          read={async () => ({ revision: '1', text: note })}
          save={async (_, text) => setNote(text)}
          close={() => setEditing(false)}
        />
      )}
      <FullscreenContext.Provider
        value={{ on: whole, toggle: () => setWhole(!whole) }}
      >
        <GigMode
          full={details}
          onFull={setDetails}
          name={name ?? ''}
          badge={
            outside
              ? 'Library'
              : list
                ? position + 1 + '/' + setOrder.length
                : (active?.slot ?? '')
          }
          status={notice}
          sound={{
            muted,
            onMute: setMuted,
            eq: <VenueEq profiles={VENUE_PROFILES} gig />,
            level: (
              <LevelSteps
                value={(master < 0 ? '−' : '+') + Math.abs(master) + '.0 dB'}
                disabled={offline}
                atMin={master <= -60}
                atMax={master >= 12}
                onStep={(by) => setMaster(master + by)}
              />
            ),
          }}
          offline={offline}
          readings={readings}
          input={-12}
          output={muted ? -60 : -6}
          trouble={
            heavy
              ? heavyRigTrouble(
                  heavyRigNotice({
                    lite: true,
                    protect: false,
                    onLite: () => setHeavy(false),
                  }),
                )
              : undefined
          }
          role={
            scenario === 'No scenes'
              ? 'Single sound'
              : list
                ? next
                  ? 'Next · ' + next.name
                  : 'End of set'
                : outside
                  ? '8 scenes'
                  : 'A–D · Scenes'
          }
          midi={
            scenario === 'No MIDI'
              ? 'MIDI disconnected'
              : footSelected
                ? floor
                  ? 'Press D again for rigs.'
                  : 'Press C again for rigs'
                : 'MIDI connected'
          }
          guitar={
            'Ibanez JIVA10' + (rig === 0 || rig === 8 ? ' · −1 semitone' : '')
          }
          current={current}
          scenes={
            scenario === 'No scenes'
              ? []
              : rig === 0 && note
                ? choices.map((scene, i) =>
                    i === 2 ? { ...scene, cue: note } : scene,
                  )
                : choices
          }
          onScene={(i) => {
            setFootSelected(false);
            setCurrent(i);
            setNotice('');
          }}
          bank={bank.map((p, i) => ({
            slot: p.slot,
            name: p.name,
            id: p.slot,
            waiting: waitingFor(i),
          }))}
          bankIndex={rig}
          library={presets}
          favourites={presets.filter((p) => favourites.includes(p.index))}
          songs={setOrder.map((i) => ({
            ...presets[i + 1]!,
            ...(waitingFor(i) && { detail: 'Sound stops while it loads' }),
          }))}
          active={presets[rig + 1]!.id}
          onPreset={(id, source) =>
            play(presets.find((p) => p.id === id)!.index, source === 'Set list')
          }
          onRig={() =>
            scenario === 'Scene note' && rig === 0 && current === 2
              ? setEditing(true)
              : setPanel('Rig')
          }
          onTuner={() => setPanel('Tuner')}
          openPicker={openPicker}
          onTools={() => setPanel('Performance tools')}
          track={
            list && scenario === 'Set list'
              ? {
                  title: 'Harbour Lights',
                  state: track,
                  onPress: () =>
                    setTrack(track === 'cued' ? 'playing' : 'cued'),
                }
              : undefined
          }
        />
      </FullscreenContext.Provider>
    </ScreenAwakeContext.Provider>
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
        'Scene note',
        'Partial bank',
        'Offline',
        'Library',
        'Set list',
        'Song outside the bank',
        'Muted',
        'Chocolate Auto Scene',
        'Floor view',
        'No MIDI',
        'Long names',
        'No scenes',
        'Six scenes',
        'Twelve scenes',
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
export const Offline: Story = {
  args: { scenario: 'Offline' },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await expect(
      screen.getByRole('button', { name: /Glass Clean/ }),
    ).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    const body = within(canvasElement.ownerDocument.body);
    const dialog = within(
      await body.findByRole('dialog', { name: 'Reconnect to Oxidal' }),
    );
    await expect(
      dialog.getByRole('link', { name: 'https://10.42.0.1' }),
    ).toHaveAttribute('href', 'https://10.42.0.1');
    await userEvent.click(
      dialog.getByRole('button', { name: 'Back to Gig Mode' }),
    );
  },
};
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
/** The song's backing track: cue it, play it, stop it. */
export const Song: Story = {
  args: { scenario: 'Set list' },
  play: async (context) => {
    const screen = within(context.canvasElement);
    for (const word of ['Cue', 'Play', 'Stop'])
      await userEvent.click(
        screen.getByRole('button', { name: `${word} Harbour Lights` }),
      );
    await expect(
      screen.getByRole('button', { name: 'Play Harbour Lights' }),
    ).toBeVisible();
    await checkFit!(context);
  },
};
/** A song that is not in memory says what a tap costs, then loads. */
export const SongOutsideTheBank: Story = {
  args: { scenario: 'Song outside the bank' },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(screen.getByRole('button', { name: 'Set list' }));
    const picker = within(await body.findByRole('dialog'));
    const [song] = picker.getAllByRole('button', {
      name: /Sound stops while it loads/,
    });
    await userEvent.click(song!);
    await expect(screen.getByRole('status')).toHaveTextContent(/^Loading /);
  },
};
export const LongName: Story = { args: { scenario: 'Long names', full: true } };
export const SingleSound: Story = { args: { scenario: 'No scenes' } };
export const SixScenes: Story = { args: { scenario: 'Six scenes' } };
/** Every pad of a long preset can be reached and played. */
export const TwelveScenes: Story = {
  args: { scenario: 'Twelve scenes' },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    const last = screen.getByRole('button', { name: /Last Chorus/ });
    last.scrollIntoView({ block: 'nearest' });
    await userEvent.click(last);
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await expect(
      screen.getByRole('heading', { level: 1, name: 'Last Chorus' }),
    ).toBeVisible();
  },
};
export const Muted: Story = {
  args: { scenario: 'Muted' },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await expect(screen.getByRole('status')).toHaveTextContent('Output muted');
    await expect(screen.getByRole('button', { name: 'Unmute' })).toBeVisible();
  },
};
/** One tap on stage when the preset needs more than the device has. */
export const TooHeavy: Story = {
  args: { scenario: 'Too heavy' },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await expect(screen.getByRole('status')).toHaveTextContent(
      'Preset too heavy',
    );
    await expect(
      screen.getByRole('button', { name: 'Switch to Lite' }),
    ).toBeVisible();
  },
};
/** The tap clears the bar and leaves the scene as it was. */
export const HeavyToLite: Story = {
  args: { scenario: 'Too heavy' },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await userEvent.click(
      screen.getByRole('button', { name: 'Switch to Lite' }),
    );
    await expect(screen.queryByText(/Preset too heavy/)).toBeNull();
  },
};
/** Unmuting clears the bar and leaves the scene and its pads as they were. */
export const Unmute: Story = {
  args: { scenario: 'Muted' },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await userEvent.click(screen.getByRole('button', { name: 'Unmute' }));
    await expect(screen.queryByText('Output muted')).toBeNull();
    await expect(
      screen.getByRole('button', { name: /Brutal/ }),
    ).toHaveAttribute('aria-pressed', 'true');
  },
};
/** Volume, Mute and Venue EQ between songs, without leaving Gig Mode. */
export const Sound: Story = {
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await userEvent.click(screen.getByRole('button', { name: 'Sound' }));
    const sheet = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog', {
        name: 'Sound',
      }),
    );
    await userEvent.click(
      sheet.getByRole('button', { name: 'Turn down 1 dB' }),
    );
    await expect(sheet.getByText('−7.0 dB')).toBeVisible();
    await userEvent.click(sheet.getByRole('button', { name: 'Mute' }));
    await expect(
      sheet.getByRole('button', { name: 'Muted · Tap to unmute' }),
    ).toHaveAttribute('aria-pressed', 'true');
  },
};
/** Venue EQ opens over Gig Mode at every width, and closing it returns there. */
export const VenueEqFromSound: Story = {
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(screen.getByRole('button', { name: 'Sound' }));
    await userEvent.click(
      await body.findByRole('button', { name: 'Venue EQ' }),
    );
    const close = await body.findByRole('button', { name: 'Close Venue EQ' });
    await userEvent.click(close);
    await expect(body.queryByRole('dialog')).toBeNull();
    await expect(
      screen.getByRole('heading', { level: 1, name: 'Brutal' }),
    ).toBeVisible();
  },
};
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
  const title = within(gig)
    .getByRole('button', { name: 'Gig Mode tools' })
    .getBoundingClientRect();
  const controls = within(gig).getByRole('group', { name: 'Display controls' });
  await expect(
    within(controls).getByRole('button', { name: 'Keep screen awake' }),
  ).toBeVisible();
  await expect(
    Math.abs(
      title.left +
        title.width / 2 -
        gig.getBoundingClientRect().left -
        gig.clientWidth / 2,
    ),
  ).toBeLessThan(1);
  const box = controls.getBoundingClientRect();
  await expect(box.top >= title.bottom || box.left >= title.right).toBe(true);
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
export const AtlasPhoneFull: Story = {
  globals: { viewport: { value: 'iphone16', isRotated: false } },
  args: { scenario: 'Library', full: true },
  play: checkFit,
};
export const OfflineLandscapeFull: Story = {
  globals: { viewport: { value: 'foldCover', isRotated: true } },
  args: { scenario: 'Offline', full: true },
  play: checkFit,
};

const bankAt = (value: string, isRotated = false): Story => ({
  ...at(value, isRotated),
  args: { scenario: 'Partial bank' },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await userEvent.click(screen.getByRole('button', { name: 'Gapless Bank' }));
    const page = within(screen.getByRole('region', { name: 'Gapless Bank' }));
    await expect(
      page.getByRole('button', { name: 'Page 1, playing' }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(
      page.getByRole('button', { name: /Beefy Blues/, pressed: true }),
    ).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Page 4' }));
    await expect(
      page.getByRole('button', { name: /4B.*Not loaded/ }),
    ).toBeVisible();
    const gig = page.getByRole('navigation').parentElement!;
    await expect(gig.scrollWidth).toBeLessThanOrEqual(gig.clientWidth);
    await expect(gig.scrollHeight).toBeLessThanOrEqual(window.innerHeight);
    for (const button of page.getAllByRole('button')) {
      await expect(button.offsetWidth).toBeGreaterThanOrEqual(44);
      await expect(button.offsetHeight).toBeGreaterThanOrEqual(44);
      await expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
    }
  },
});
export const BankPhone = bankAt('iphone16');
export const BankPhoneLandscape = bankAt('iphone16', true);
export const BankFoldCover = bankAt('foldCover');
export const BankFoldOpen = bankAt('foldOpen');

const xrFloor = (isRotated: boolean): Story => ({
  ...at('iphoneXr', isRotated),
  args: { scenario: 'Floor view', full: true },
  play: async (context) => {
    const screen = within(context.canvasElement);
    await expect(screen.getByText('Press D again for rigs.')).toBeVisible();
    await expect(
      screen.getByRole('button', { name: /Solo/, pressed: true }),
    ).toBeVisible();
    await checkFit(context);
    await userEvent.click(screen.getByRole('button', { name: 'Essentials' }));
    await checkFit(context);
    await userEvent.click(screen.getByRole('button', { name: 'Full' }));
  },
});
export const XrFloorPortrait = xrFloor(false);
export const XrFloorLandscape = xrFloor(true);

export const KeepAwake: Story = {
  args: { scenario: 'Floor view' },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    const open = screen.getByRole('button', { name: 'Keep screen awake' });
    await expect(open).toHaveAttribute('data-wake', 'active');
    await userEvent.click(open);
    const sheet = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog'),
    );
    await expect(sheet.getByRole('radio', { name: 'Auto' })).toBeChecked();
    await userEvent.click(sheet.getByRole('radio', { name: 'System default' }));
    await expect(open).toHaveAttribute('data-wake', 'off');
    await userEvent.click(sheet.getByRole('radio', { name: 'Auto' }));
    await userEvent.click(sheet.getByRole('button', { name: 'Close' }));
    await expect(screen.getByRole('heading', { name: 'Solo' })).toBeVisible();
  },
};
export const FullScreen: Story = {
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await userEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Exit full screen' }),
    );
    await expect(
      screen.getByRole('button', { name: 'Full screen' }),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: 'Keep screen awake' }),
    );
    const panel = within(document.body);
    await userEvent.click(
      await panel.findByRole('button', { name: 'Full screen' }),
    );
    await expect(
      panel.getByRole('button', { name: 'Exit full screen' }),
    ).toBeVisible();
  },
};
export const AwakePaused: Story = { args: { wake: 'paused' } };
export const AwakeUnavailable: Story = { args: { wake: 'unavailable' } };
export const AwakeDenied: Story = {
  args: { wake: 'denied' },
  play: async ({ canvasElement }) => {
    const open = within(canvasElement).getByRole('button', {
      name: 'Keep screen awake: Screen may sleep',
    });
    await expect(open).toHaveAttribute('data-wake', 'denied');
    await userEvent.click(open);
    const sheet = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog'),
    );
    await userEvent.click(
      sheet.getByRole('button', { name: 'Retry keep-awake' }),
    );
    await expect(open).toHaveAttribute('data-wake', 'active');
    await userEvent.click(sheet.getByRole('button', { name: 'Close' }));
  },
};

export const PersonalSceneNote: Story = {
  globals: { viewport: { value: 'foldCover', isRotated: true } },
  args: { scenario: 'Scene note', full: true },
  play: async (context) => {
    const body = within(context.canvasElement.ownerDocument.body);
    const note =
      'Neck pickup · Play softly through the next verse and let the last chord ring out';
    const input = await body.findByRole('textbox', { name: /Playing note/ });
    await userEvent.clear(input);
    await userEvent.type(input, note);
    await userEvent.click(body.getByRole('button', { name: 'Save note' }));
    await body.findByText(note);
    await checkFit(context);
    await userEvent.click(body.getByRole('button', { name: 'Rig' }));
    await userEvent.click(
      await body.findByRole('button', { name: 'Restore factory cue' }),
    );
    await body.findByText('Bridge pickup · Palm mute low strings');
  },
};
