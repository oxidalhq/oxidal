import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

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

export const CaptureArtwork: Story = {
  args: { example: 'nested' },
  play: async ({ canvas, userEvent }) => {
    const path = within(
      canvas.getByRole('navigation', { name: 'Signal path' }),
    );
    await userEvent.click(
      path.getByRole('button', { name: /TONE3000 AC30 swell/ }),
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
      canvas.getByRole('button', { name: 'Unsaved Bypass Gate' }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    await expect(
      canvas.getByRole('button', { name: 'LV2 Gate' }),
    ).toBeVisible();
  },
};
export const PinnedAmpAndCab: Story = {
  args: { example: 'quiet', memory: 'two-forms' },
  play: async ({ canvas, userEvent }) => {
    const amp = canvas.getByRole('button', { name: 'NAM Tweed 57' });
    await userEvent.click(amp);
    await userEvent.click(canvas.getByRole('button', { name: 'Pin block' }));
    await userEvent.click(canvas.getByRole('button', { name: 'IR Open 2×12' }));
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
    await userEvent.click(button('LV2 Bloom Oxidal'));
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
