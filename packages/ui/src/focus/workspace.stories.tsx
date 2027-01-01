// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ListNumbers, MusicNotes } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, waitFor, within } from 'storybook/test';

// Loaded with the page, so a slow machine does not fail the stories that open it.
import '../screens/settings';
import { Caption, Eyebrow } from '../components/ui/text';
import { cn } from '../lib/cn';
import { layoutOf } from '../lib/dock-layout';
import { DockPlayer } from '../patterns/dock-player';
import { type DockTool, DockZones } from '../patterns/dock-zones';
import { ProductFooter } from '../patterns/product-footer';
import type { CanvasNoteData } from '../widgets/canvas-note';
import { RigFocus } from './rig-workspace';

const meta = {
  title: 'Focus/Experience/Workspace',
  component: RigFocus,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof RigFocus>;
export default meta;
type Story = StoryObj<typeof meta>;

export const LiveShow: Story = { args: { example: 'show' } };
export const QuietPractice: Story = { args: { example: 'quiet' } };
export const Soundcheck: Story = {
  args: { example: 'show', memory: 'soundcheck' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '375 ms' }));
    const time = canvas.getByRole('spinbutton', {
      name: 'Time in milliseconds',
    });
    await userEvent.clear(time);
    await userEvent.type(time, '420');
    await userEvent.click(canvas.getByRole('button', { name: 'Apply' }));
    await expect(canvas.getByRole('slider', { name: 'Time' })).toHaveAttribute(
      'aria-valuenow',
      '420',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    await expect(canvas.getByRole('slider', { name: 'Time' })).toHaveAttribute(
      'aria-valuenow',
      '375',
    );
  },
};
export const OnStage: Story = {
  args: { example: 'stage' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /07.*Solo/ }));
    await userEvent.click(canvas.getByRole('button', { name: /10.*Outro/ }));
    await expect(
      canvas.getByRole('button', { name: /10.*Outro/ }),
    ).toHaveAttribute('aria-expanded', 'false');
    await expect(canvas.getByRole('slider', { name: 'Mix' })).toHaveAttribute(
      'aria-valuenow',
      '46',
    );
    await expect(canvas.getByRole('button', { name: 'On' })).toBeDisabled();
    await userEvent.click(canvas.getByRole('button', { name: /10.*Outro/ }));
    await userEvent.click(canvas.getByRole('button', { name: /07.*Solo/ }));
  },
};
export const SettingsOverRig: Story = {
  args: { example: 'show', memory: 'settings' },
  play: async ({ canvas, userEvent }) => {
    const tools = canvas.getByRole('button', { name: 'Tools' });
    await userEvent.click(tools);
    await userEvent.click(canvas.getByRole('button', { name: 'Settings' }));
    await userEvent.click(canvas.getByRole('button', { name: /^MIDI$/ }));
    await expect(
      await canvas.findByText('MIDI Captain STD 10', {}, { timeout: 15000 }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Close tools' }));
    await expect(tools).toHaveFocus();
    await expect(
      canvas.getByRole('button', { name: 'Pause backing' }),
    ).toBeVisible();
  },
};

export const RestoredTone: Story = {
  args: { example: 'restored' },
  play: async ({ canvas, userEvent }) => {
    const path = within(
      canvas.getByRole('navigation', { name: 'Signal path' }),
    );
    const logo = path.getByRole('img', { name: 'TONE3000' });
    await expect(logo.getAttribute('src')).toMatch(
      /^\/brand\/credits\/(tone3000|t3k)\.svg$/,
    );
    await expect(logo).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: /Tone details.*Plexi 50/ }),
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Model 2' }));
    await expect(
      canvas.getByRole('button', { name: 'Model 2' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(canvas.getByRole('button', { name: 'Close tools' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    await expect(
      canvas.getByRole('region', { name: 'Block editor' }),
    ).toHaveTextContent('Plexi 50 · 1');
  },
};

/** The whole rig drawn as gear. Links meet each piece at its own edge. */
export const GearBlocks: Story = {
  args: { example: 'nested' },
  beforeEach: () => {
    localStorage.setItem('oxidal.focus.capture-artwork', 'gear');
    return () => localStorage.removeItem('oxidal.focus.capture-artwork');
  },
  play: async ({ canvasElement }) => {
    // On a phone the style is chosen in Rig preferences, not on the canvas.
    await waitFor(() =>
      expect(canvasElement.querySelector('.gear-label')).not.toBeNull(),
    );
    const names = [
      ...canvasElement.querySelectorAll<HTMLElement>('.gear-label'),
    ].map((label) => label.getBoundingClientRect());
    await expect(names.length).toBeGreaterThan(3);
    const gear = [
      ...canvasElement.querySelectorAll('[data-slot="gear-shape"]'),
    ].map((shape) => shape.getBoundingClientRect());
    // No name runs into the gear of the path below it.
    for (const name of names)
      for (const shape of gear)
        await expect(
          name.right <= shape.left ||
            shape.right <= name.left ||
            name.bottom <= shape.top + 1 ||
            shape.bottom <= name.top + 1,
        ).toBe(true);
  },
};

export const CaptureArtwork: Story = {
  args: { example: 'nested' },
  play: async ({ canvas, userEvent }) => {
    const path = within(
      canvas.getByRole('navigation', { name: 'Signal path' }),
    );
    await userEvent.click(
      path.getByRole('button', { name: /^TONE3000 Amp AC30 swell/ }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Find selected block' }),
    );
    const editor = within(canvas.getByRole('region', { name: 'Block editor' }));
    const art = editor.getByRole('button', {
      name: /Show pictures of AC30 swell/,
    });
    await expect(art.querySelector('img')).toHaveAttribute(
      'src',
      '/examples/ac30.svg',
    );
    await expect(
      editor.getByRole('link', { name: '@jane.capture' }),
    ).toHaveAttribute('href', 'https://www.tone3000.com/jane.capture');
    await expect(
      editor.getByRole('link', { name: /View capture/ }),
    ).toHaveAttribute('href', 'https://www.tone3000.com/tones/12345');
    await expect(editor.getByText('Lite')).toHaveAttribute('data-state', 'on');
  },
};
export const PresetNamSize: Story = {
  args: { example: 'restored' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Preset settings' }),
    );
    const settings = within(
      canvas.getByRole('region', { name: 'Preset settings' }),
    );
    await userEvent.click(settings.getByText('Lite'));
    await userEvent.click(
      settings.getByRole('button', { name: 'Close tools' }),
    );
    const editor = within(canvas.getByRole('region', { name: 'Block editor' }));
    await expect(editor.getByText('Lite')).toHaveAttribute('data-state', 'on');
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    await expect(editor.getByText('Full')).toHaveAttribute('data-state', 'on');
  },
};
export const Perform: Story = { args: { example: 'perform' } };
export const SplitJoinSplit: Story = { args: { example: 'splits' } };
export const NestedTenAmps: Story = { args: { example: 'nested' } };
export const BuildFromEmpty: Story = { args: { example: 'empty' } };

export const PerformAndReturn: Story = {
  args: { example: 'show', memory: 'perform-return' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Perform view' }));
    await expect(
      canvas.getByRole('group', { name: /Footswitches.*10 switches/ }),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Recall 10 Outro' }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Edit, back to Rig' }),
    );
    await expect(canvas.getByRole('slider', { name: 'Mix' })).toHaveAttribute(
      'aria-valuenow',
      '46',
    );
    await expect(
      canvas.getByRole('button', { name: /10.*Outro/ }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Pause backing' }),
    ).toBeVisible();
  },
};
export const EditAndRecall: Story = {
  args: { example: 'show', memory: 'scene-draft' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /07.*Solo/ }));
    const picker = within(canvas.getByRole('region', { name: 'Scenes' }));
    await userEvent.click(picker.getByRole('button', { name: 'Edit scenes' }));
    const gate = canvas.getByRole('switch', { name: 'Gate in Solo' });
    await userEvent.click(gate);
    await expect(gate).toHaveAttribute('aria-checked', 'false');
    await expect(
      canvas.getByRole('switch', { name: 'Gate in Verse' }),
    ).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(canvas.getByRole('button', { name: 'Apply scenes' }));
    await expect(
      canvas.getByRole('button', { name: /^Unsaved LV2 Bypass Gate/ }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    await expect(
      canvas.getByRole('button', { name: /^LV2 gate Gate/ }),
    ).toBeVisible();
  },
};
export const PinnedAmpAndCab: Story = {
  args: { example: 'quiet', memory: 'two-forms' },
  play: async ({ canvas, userEvent }) => {
    const amp = canvas.getByRole('button', { name: /^NAM Tweed 57\b/ });
    await userEvent.click(amp);
    await userEvent.click(canvas.getByRole('button', { name: 'Pin block' }));
    await userEvent.click(
      canvas.getByRole('button', { name: /^IR Open 2×12/ }),
    );
    await expect(canvas.getByRole('slider', { name: 'Level' })).toBeVisible();
    if (window.matchMedia('(min-width:680px)').matches) {
      const output = canvas.getByRole('slider', { name: 'Output' });
      await expect(output).toBeVisible();
      output.focus();
      await userEvent.keyboard('{ArrowRight}');
      await expect(output).toHaveAttribute('aria-valuenow', '-2.5');
      await expect(
        canvas.getByRole('slider', { name: 'Level' }),
      ).toHaveAttribute('aria-valuenow', '-2');
      await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    } else
      await expect(canvas.getByRole('button', { name: 'Pins' })).toBeVisible();
  },
};

export const DelayAndReverb: Story = {
  args: { example: 'show', memory: 'visual' },
  play: async ({ canvas, userEvent }) => {
    const button = (name: string) => canvas.getByRole('button', { name });
    const slider = (name: string) => canvas.getByRole('slider', { name });
    slider('Time and feedback').focus();
    await userEvent.keyboard('{ArrowUp}');
    await expect(slider('Feedback')).toHaveAttribute('aria-valuenow', '48');
    await expect(slider('Time')).toHaveAttribute('aria-valuenow', '375');
    await userEvent.click(button('Undo'));
    await expect(slider('Feedback')).toHaveAttribute('aria-valuenow', '42');
    await userEvent.click(
      canvas.getByRole('button', { name: /^Reverb Bloom/ }),
    );
    slider('Decay and mix').focus();
    await userEvent.keyboard('{ArrowUp}');
    await expect(slider('Mix')).toHaveAttribute('aria-valuenow', '25');
    await userEvent.click(button('Undo'));
    await expect(slider('Mix')).toHaveAttribute('aria-valuenow', '20');
  },
};
export const PresetSettings: Story = {
  args: { example: 'studio', memory: 'general' },
  play: async ({ canvas, userEvent }) => {
    const settings = () =>
      within(canvas.getByRole('region', { name: 'Preset settings' }));
    const open = () =>
      userEvent.click(canvas.getByRole('button', { name: 'Preset settings' }));
    await open();
    await userEvent.click(settings().getByText('Routing'));
    await userEvent.click(
      settings().getByRole('button', { name: 'Left input' }),
    );
    await userEvent.click(
      settings().getByRole('button', { name: 'Close tools' }),
    );
    await open();
    await userEvent.click(settings().getByText('Routing'));
    await expect(
      settings().getByRole('button', { name: 'Left input' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(
      settings().getByRole('button', { name: 'Close tools' }),
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    await open();
    await userEvent.click(settings().getByText('Routing'));
    await expect(
      settings().getByRole('button', { name: 'Stereo input' }),
    ).toHaveAttribute('aria-pressed', 'true');
  },
};

export const SwitchingDuringPlayback: Story = {
  args: { example: 'show', memory: 'switching' },
};

export const ScenePreview: Story = {
  args: { example: 'show', memory: 'preview' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /07.*Solo/ }));
    await userEvent.click(
      canvas.getByRole('button', { name: 'Preview changes' }),
    );
    const picker = within(canvas.getByRole('group', { name: 'Recall scene' }));
    await userEvent.click(picker.getByRole('button', { name: /02.*Verse$/ }));
    await expect(canvas.getByText('Playing · Solo')).toBeVisible();
    await expect(canvas.getByText(/Echo B · Mix 28 % → 12 %/)).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Recall Verse' }),
    ).toBeVisible();
  },
};
export const PersonalControls: Story = {
  args: { example: 'show', memory: 'personal' },
  play: async ({ canvas, userEvent }) => {
    const click = (name: string | RegExp) =>
      userEvent.click(canvas.getByRole('button', { name }));
    await click('Tools');
    await click('My controls');
    await click(/^Mix.*Pin/);
    await userEvent.selectOptions(
      canvas.getByRole('combobox', { name: 'Choose a block' }),
      'bloom',
    );
    await click(/^Decay.*Pin/);
    await click('Show my controls');
    await expect(
      canvas.getByRole('slider', { name: 'Echo B · Mix' }),
    ).toHaveAttribute('aria-valuenow', '28');
    await expect(
      canvas.getByRole('slider', { name: 'Bloom · Decay' }),
    ).toBeVisible();
  },
};
export const SetSoundcheck: Story = {
  args: { example: 'show', memory: 'set-review' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Tools' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Soundcheck' }));
    await expect(canvas.getByText('2 to check')).toBeVisible();
    await expect(canvas.getByText('Lead boost +2 dB')).toBeVisible();
  },
};
export const RehearseSection: Story = {
  args: { example: 'show', memory: 'rehearse' },
  play: async ({ canvas, userEvent }) => {
    const click = (name: string | RegExp) =>
      userEvent.click(canvas.getByRole('button', { name }));
    await click(/Player and stems/);
    await click(/Loop Solo/);
    await click('Close tools');
    await click('Perform view');
    await click('Edit, back to Rig');
    await click(/Player and stems/);
    await expect(
      canvas.getByRole('button', { name: 'Stop loop' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Pause backing' }),
    ).toBeVisible();
  },
};
export const CaptureDiscovery: Story = {
  args: { example: 'empty', memory: 'discovery' },
  play: async ({ canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    const click = async (name: string | RegExp) =>
      userEvent.click(await body.findByRole('button', { name }));
    await click(/Add a block between IN and OUT/i);
    await click(/^Amp or pedal/);
    await click('Download High gain lead');
    await expect(
      body.getByText(/Download failed · Rig unchanged/),
    ).toBeVisible();
    await click('Retry High gain lead');
    await expect(
      body.getByRole('button', { name: 'Add High gain lead' }),
    ).toBeVisible();
  },
};

export const RepeatedEntry: Story = {
  args: { example: 'show', memory: 'reprise' },
  play: async ({ canvas, userEvent }) => {
    const click = (name: string | RegExp) =>
      userEvent.click(canvas.getByRole('button', { name }));
    await click('Tools');
    await click('Soundcheck');
    await click('Cue entry 09');
    await expect(
      canvas.getByRole('button', { name: /02.*Verse$/ }),
    ).toBeVisible();
    await click(/Player and stems/);
    await expect(
      canvas.getByRole('button', { name: 'Guitar · Playing' }),
    ).toBeVisible();
    await expect(canvas.getByText(/Entry 09 · Reprise/)).toBeVisible();
  },
};

const SET = [
  ['Opening Drive', 'Mine · 3 scenes · 1 NAM + 4 fx'],
  ['Clean room', 'Mine · 2 scenes · 1 NAM + 1 IR'],
  ['Glass Harbour', 'Oxidal sounds · 4 scenes · 6 fx'],
  ['Clean room', 'Mine · 2 scenes · 1 NAM + 1 IR'],
  ['Last Train', 'Mine · 2 scenes · 1 NAM + 3 fx'],
] as const;

/** The docked Set list as the app draws it: numbered entries, repeats kept. */
function SampleSetList() {
  return (
    <section className="grid gap-1 p-3" aria-label="Set list">
      <Eyebrow>Set list · 2 of {SET.length}</Eyebrow>
      <ul className="m-0 grid list-none gap-0.5 p-0">
        {SET.map(([name, summary], i) => (
          <li key={i}>
            <button
              type="button"
              aria-current={i === 1 ? 'true' : undefined}
              className={cn(
                'grid w-full grid-cols-[1.25rem_minmax(0,1fr)] items-baseline gap-x-2 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring',
                i === 1 && 'bg-accent font-semibold',
              )}
            >
              <span className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                {i + 1}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm">{name}</span>
                <span className="block truncate text-xs font-normal text-muted-foreground">
                  {summary}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SHOW_NOTES: CanvasNoteData[] = [
  {
    id: 'note-solo',
    tone: 'paper',
    x: 40,
    y: -250,
    text: '**Verse 2:** roll the guitar volume back, let the *Tweed* clean up.',
  },
  {
    id: 'note-room',
    tone: 'sage',
    x: 620,
    y: 150,
    text: 'G      D\nSlow down by the river\nEm     C\nand wait for the light',
    fixed: true,
  },
];

function DocksAndNotesExample() {
  const [expanded, setExpanded] = useState(false);
  const tools: DockTool[] = [
    {
      id: 'setlist',
      title: 'Set list',
      icon: <ListNumbers />,
      content: <SampleSetList />,
    },
    {
      id: 'player',
      title: 'Player',
      icon: <MusicNotes />,
      content: (
        <DockPlayer
          expanded={expanded}
          onExpandedChange={setExpanded}
          compact={<Caption>Clean room · backing track · 1:14 / 3:42</Caption>}
          full={<strong>Clean room · 3:42</strong>}
        />
      ),
    },
  ];
  const [layout, setLayout] = useState(() =>
    layoutOf({ left: ['setlist'], right: ['player'] }),
  );
  return (
    <div className="h-dvh bg-background text-foreground">
      <DockZones focus tools={tools} layout={layout} onLayout={setLayout}>
        {() => (
          <div className="relative min-h-0 flex-1 [&_.rf]:h-full">
            <RigFocus example="quiet" notes={SHOW_NOTES} dockInset={300} />
          </div>
        )}
      </DockZones>
    </div>
  );
}

/** Focus with a docked Set list, the Player and two canvas notes. */
export const DocksAndNotes: Story = {
  name: 'Docks and notes',
  render: () => <DocksAndNotesExample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const set = canvas.getByRole('region', { name: 'Set list' });
    await expect(within(set).getAllByText('Clean room')).toHaveLength(2);
    await expect(
      await canvas.findByRole('note', { name: /Note: Verse 2/ }),
    ).toBeVisible();
  },
};

const REPOSITORY = 'https://github.com/oxidalhq/oxidal';
const details = {
  version: '0.1.0',
  releaseHref: `${REPOSITORY}/releases/tag/v0.1.0`,
  author: 'Richard Sentino',
  aboutHref: '#about',
  licence: 'AGPL-3.0',
  licenceHref: `${REPOSITORY}/blob/main/LICENSE`,
};
const footer = <ProductFooter {...details} />;
const credit = <ProductFooter {...details} beside />;

/**
 * The version, author and licence: beside the logo where the screen has room,
 * and one line under the controls on a phone. Performing and the locked stage
 * view hide both. The About page shows the same details.
 */
export const ProductFooterLine: Story = {
  name: 'Product footer',
  render: () => <RigFocus example="studio" footer={footer} credit={credit} />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: '0.1.0' })).toHaveAttribute(
      'href',
      `${REPOSITORY}/releases/tag/v0.1.0`,
    );
    await expect(
      canvas.getByRole('link', { name: 'Richard Sentino' }),
    ).toHaveAttribute('href', '#about');
    await expect(
      canvas.getByRole('link', { name: 'AGPL-3.0' }),
    ).toHaveAttribute('href', `${REPOSITORY}/blob/main/LICENSE`);
  },
};

/** The same line while performing: hidden, so the stage stays clear. */
export const ProductFooterHiddenWhilePerforming: Story = {
  name: 'Product footer hidden while performing',
  render: () => <RigFocus example="perform" footer={footer} credit={credit} />,
  play: async ({ canvas }) => {
    await expect(canvas.queryByLabelText('About this build')).toBeNull();
  },
};

export const KeepAwake: Story = {
  args: { example: 'show' },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const open = canvas.getByRole('button', { name: 'Keep screen awake' });
    await expect(open).toHaveAttribute('data-wake', 'off');
    await userEvent.click(open);
    const sheet = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog'),
    );
    await userEvent.click(sheet.getByRole('radio', { name: 'Always on' }));
    await expect(open).toHaveAttribute('data-wake', 'active');
    await userEvent.click(sheet.getByRole('button', { name: 'Close' }));
    await expect(
      canvas.getByRole('button', { name: 'Perform view' }),
    ).toBeVisible();
  },
};
