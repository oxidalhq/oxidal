// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { List, Metronome, MusicNotes } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import { Caption, Eyebrow } from '../components/ui/text';
import { interval } from '../lib/transpose';
import { MetronomeButton } from '../patterns/metronome';
import { TransposePanel } from '../patterns/transpose';
import { RigMetronome } from './rig-metronome.demo';

function Placement() {
  const [setting, set] = useState({
    semitones: -1,
    enabled: true,
    smoothChords: false,
    keepTone: false,
  });
  const [click, setClick] = useState({ bpm: 96, level: -12 });
  const [running, run] = useState(false);
  const [panel, open] = useState<'shift' | 'tempo' | 'tools'>('shift');
  const label = setting.enabled ? interval(setting.semitones) : 'Off';
  const shift = (perform: boolean) => (
    <Button
      variant={setting.enabled ? 'default' : perform ? 'outline' : 'ghost'}
      aria-label={'Transpose ' + label}
      onClick={() => open('shift')}
    >
      <MusicNotes />
      {perform ? 'Transpose ' + label : setting.enabled ? label : 'Transpose'}
    </Button>
  );
  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-4 md:grid-cols-2">
      <div className="grid content-start gap-5">
        <div className="grid gap-2">
          <Eyebrow>Rig</Eyebrow>
          <div
            role="toolbar"
            aria-label="Rig"
            className="flex flex-wrap items-center gap-1 rounded-lg border border-border p-1"
          >
            <MetronomeButton
              running={running}
              bpm={click.bpm}
              beat={0}
              accents={['strong', 'normal', 'normal', 'normal']}
              onToggle={() => run(!running)}
              onOpen={() => open('tempo')}
            />
            {shift(false)}
          </div>
        </div>
        <div className="grid gap-2">
          <Eyebrow>Perform</Eyebrow>
          <div
            role="toolbar"
            aria-label="Perform"
            className="flex flex-wrap gap-2 rounded-lg border border-border p-2"
          >
            <Button variant="outline" onClick={() => open('tempo')}>
              Tap · {click.bpm}
            </Button>
            {shift(true)}
          </div>
        </div>
        <div className="grid justify-items-start gap-2">
          <Eyebrow>Compact Rig</Eyebrow>
          <Button variant="outline" onClick={() => open('tools')}>
            <List /> Tools {setting.enabled && label}
          </Button>
          <Caption>
            Choose Transpose under Practice. All three views share one setting
            in this preview.
          </Caption>
        </div>
      </div>
      <div className="rounded-xl border border-border bg-card p-4">
        {panel === 'shift' ? (
          <TransposePanel
            {...setting}
            disabled={false}
            running
            onChange={(semitones, enabled) =>
              set({ ...setting, semitones, enabled })
            }
            onSound={(sound) => set({ ...setting, ...sound })}
          />
        ) : panel === 'tempo' ? (
          <RigMetronome
            click={click}
            running={running}
            onClick={setClick}
            onRunning={run}
          />
        ) : (
          <div className="grid justify-items-start gap-2">
            <Eyebrow>Practice</Eyebrow>
            <Button variant="ghost" onClick={() => open('tempo')}>
              <Metronome />
              Metronome
            </Button>
            <Button variant="ghost" onClick={() => open('shift')}>
              <MusicNotes />
              Transpose
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Demo() {
  const [setting, set] = useState({
    semitones: -1,
    enabled: true,
    smoothChords: false,
    keepTone: false,
  });
  return (
    <div className="max-w-xs p-4">
      <TransposePanel
        {...setting}
        running
        disabled={false}
        onChange={(semitones, enabled) =>
          set({ ...setting, semitones, enabled })
        }
        onSound={(sound) => set({ ...setting, ...sound })}
      />
    </div>
  );
}
export default { title: 'Focus/Transpose', component: Demo } satisfies Meta<
  typeof Demo
>;
export const WhereToFindIt: StoryObj<typeof Demo> = {
  render: () => <Placement />,
};
export const Guitar: StoryObj<typeof Demo> = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Down one semitone' }),
    );
    await expect(canvas.getByLabelText('Transpose interval')).toHaveTextContent(
      '−2',
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Guitar transpose On' }),
    );
    await expect(
      canvas.getByRole('button', { name: 'Guitar transpose Off' }),
    ).toHaveAttribute('aria-pressed', 'false');
    await expect(canvas.getByLabelText('Transpose interval')).toHaveTextContent(
      '−2',
    );
    const smooth = canvas.getByRole('switch', { name: 'Smooth chords' });
    const tone = canvas.getByRole('switch', { name: 'Keep tone' });
    await userEvent.click(smooth);
    await expect(smooth).toBeChecked();
    await expect(tone).not.toBeChecked();
    await userEvent.click(tone);
    await userEvent.click(smooth);
    await expect(smooth).not.toBeChecked();
    await expect(tone).toBeChecked();
    // Choosing a sound leaves the interval and the power alone.
    await expect(canvas.getByLabelText('Transpose interval')).toHaveTextContent(
      '−2',
    );
    await expect(
      canvas.getByRole('button', { name: 'Guitar transpose Off' }),
    ).toBeVisible();
  },
};
