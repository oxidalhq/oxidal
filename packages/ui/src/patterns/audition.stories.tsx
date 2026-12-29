// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import {
  Audition,
  type AuditionCommand,
  type AuditionState,
  type Take,
} from './audition';

const meta: Meta = {
  title: 'Classic/Library/Blind audition',
  parameters: { layout: 'padded' },
};
export default meta;

const scenes = [
  { id: 'clean', name: 'Clean' },
  { id: 'lead', name: 'Lead' },
];
const sounds = [
  { revision: 'a', name: 'Glass Clean', scene: 'clean', scene_name: 'Clean' },
  { revision: 'b', name: 'Velvet Drive', scene: 'lead', scene_name: 'Lead' },
  { revision: 'c', name: 'Night Echo' },
];
const phrases = [
  'Soft and hard picking',
  'Open chords',
  'Sustained notes with pauses',
].map((passage, index) => ({
  recording: String(index),
  start: 0,
  seconds: 4,
  guitar: 'Studio guitar',
  pickup: 'Neck',
  tuning: 'Standard E',
  level: '−12 dBFS peak',
  passage,
}));
const takes: Take[] = [2, 0, 1].map((index, i) => ({
  ...sounds[index],
  label: (['A', 'B', 'C'] as const)[i]!,
  original: index === 0,
  scenes,
  url: String(index),
  raw_lufs: -18 - index,
  measurements: { centre_hz: 400 + index * 300, loud_to_soft_db: 8 + index },
  gain_db: index - 2,
  details: { gains: [{ node: 'stage', values: [(4 + index) / 10] }] },
}));
const comparison: NonNullable<AuditionState['comparison']> = {
  id: 'test',
  status: 'ready',
  passage: phrases[0]!,
  progress: 3,
  stale: [],
  takes,
  revealed: false,
};
const initial: AuditionState = {
  comparison,
  phrases,
  preferences: [],
  sounds,
  gear: [],
  recordings: phrases.map((p) => ({
    id: p.recording,
    title: p.passage,
    seconds: 12,
  })),
};

function demoUpdate(
  state: AuditionState,
  action: AuditionCommand,
): AuditionState {
  const round = state.comparison ?? comparison;
  switch (action.action) {
    case 'start':
      return {
        ...state,
        comparison: {
          ...comparison,
          passage: action.passage,
          takes: takes.map(({ label }, i) => {
            const source = action.sounds[(i + 2) % 3]!;
            const base = takes.find((t) => t.revision === source.revision)!;
            return {
              ...base,
              label,
              original: source.revision === action.sounds[0]?.revision,
            };
          }),
        },
      };
    case 'reveal':
      return { ...state, comparison: { ...round, revealed: true } };
    case 'vote':
      return { ...state, comparison: { ...round, vote: action.label } };
    case 'cancel':
      return { ...state, comparison: { ...round, status: 'cancelled' } };
    case 'resume':
    case 'next':
    case 'retry':
      return {
        ...state,
        comparison: {
          ...comparison,
          passage: round.passage,
          takes: round.takes.map(({ label }, i) => ({
            ...round.takes[(i + 1) % 3]!,
            label,
          })),
          id: round.id + '-retry',
        },
      };
    case 'discard':
      return { ...state, comparison: null };
    case 'keep':
      return {
        ...state,
        comparison: { ...round, kept: { revision: 'copy', name: action.name } },
      };
    case 'save_preference':
      return {
        ...state,
        preferences: [
          {
            id: 'choice',
            choice: round.vote ?? '',
            guitar: action.guitar,
            context: action.context,
            reason: action.reason,
          },
        ],
      };
    case 'correct':
      return {
        ...state,
        ...('text' in action
          ? { notes: [{ id: action.preference, text: action.text }] }
          : { preferences: [{ ...action, id: action.preference }] }),
      };
    case 'forget':
      return {
        ...state,
        notes: state.notes?.filter((n) => n.id !== action.preference),
        preferences: state.preferences.filter(
          (p) => p.id !== action.preference,
        ),
      };
    case 'reset':
      return { ...state, notes: [], preferences: [] };
  }
}

// Short test pulses make the switching clock audible without recordings.
async function pulse(context: AudioContext, take: Take) {
  const buffer = context.createBuffer(
    1,
    context.sampleRate * 4,
    context.sampleRate,
  );
  const samples = buffer.getChannelData(0);
  const hz = [220, 330, 440][Number(take.url)] ?? 220;
  for (let frame = 0; frame < samples.length; frame++) {
    const second = frame / context.sampleRate;
    samples[frame] =
      0.035 *
      Math.sin(2 * Math.PI * hz * second) *
      Math.exp(-15 * (second % 0.5));
  }
  return buffer;
}

function Demo({ start = initial }: { start?: AuditionState }) {
  const [state, setState] = useState(start);
  return (
    <div className="mx-auto grid max-w-2xl gap-3">
      <p className="text-sm text-muted-foreground">
        Demo · Browser previews use quiet test pulses.
      </p>
      <Audition
        state={state}
        send={(command) => setState(demoUpdate(state, command))}
        load={pulse}
        backing={{
          tracks: [{ id: 'pulse', title: 'Demo pulse', seconds: 4 }],
          load: (context) => pulse(context, { label: 'A', url: '2' }),
        }}
      />
    </div>
  );
}

export const Blind: StoryObj = { render: () => <Demo /> };
export const ReadyToPrepare: StoryObj = {
  render: () => <Demo start={{ ...initial, comparison: null }} />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.selectOptions(page.getByLabelText('Saved passage'), '1');
    await expect(page.getByLabelText('Passage')).toHaveValue('Open chords');
    await userEvent.click(
      page.getByRole('button', { name: 'Prepare blind audition' }),
    );
    await expect(page.getByRole('button', { name: 'Play C' })).toBeVisible();
    await expect(page.queryByText(/Velvet Drive/)).toBeNull();
  },
};
export const RevealAndKeep: StoryObj = {
  render: () => <Demo />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.queryByText(/Glass Clean/)).toBeNull();
    await userEvent.click(page.getByRole('button', { name: 'Choose C' }));
    await userEvent.click(page.getByRole('button', { name: 'Reveal sounds' }));
    await expect(page.getByText(/Glass Clean.*Original/)).toBeVisible();
    await expect(
      page.getByText('Saved preferences and notes (0)'),
    ).toBeVisible();
    await userEvent.type(page.getByLabelText('New preset name'), 'Club lead');
    await userEvent.click(page.getByRole('checkbox', { name: 'Lead' }));
    await userEvent.click(page.getByRole('button', { name: 'Keep in Mine' }));
    await expect(page.getByText(/Saved Club lead in Mine/)).toBeVisible();
    await expect(page.queryByRole('button', { name: 'Play A' })).toBeNull();
  },
};

export const CabinetChanged: StoryObj = {
  render: () => (
    <Demo start={{ ...initial, comparison: { ...comparison, stale: ['C'] } }} />
  ),
};
export const RetrySelection: StoryObj = {
  render: () => <Demo start={{ ...initial, comparison: null }} />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.selectOptions(page.getByLabelText('Saved passage'), '2');
    await userEvent.click(
      page.getByRole('button', { name: 'Prepare blind audition' }),
    );
    for (const step of [0, 1]) {
      if (step) {
        await userEvent.click(
          page.getByRole('button', { name: 'Prepare again' }),
        );
        const dialog = await within(
          canvasElement.ownerDocument.body,
        ).findByRole('dialog');
        await userEvent.click(
          within(dialog).getByRole('button', { name: 'Prepare again' }),
        );
      }
      await userEvent.click(
        page.getByRole('button', { name: 'Reveal sounds' }),
      );
      const original = page.getByText(/Night Echo.*Original/);
      await expect(original).toBeVisible();
      await expect(original.parentElement).toHaveTextContent(
        'Original -20.0 LUFS',
      );
      await expect(page.queryByText(/Glass Clean.*Clean.*Original/)).toBeNull();
    }
  },
};
export const StaleCabinet: StoryObj = {
  render: () => (
    <Demo start={{ ...initial, comparison: { ...comparison, stale: ['C'] } }} />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.queryByRole('button', { name: 'Play C' })).toBeNull();
    await userEvent.click(page.getByRole('button', { name: 'Prepare again' }));
    await expect(page.getByRole('button', { name: 'Play C' })).toBeVisible();
  },
};
export const Rendering: StoryObj = {
  render: () => (
    <Demo
      start={{
        ...initial,
        comparison: { ...comparison, status: 'rendering', progress: 1 },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(
      page.getByRole('button', { name: 'Cancel rendering' }),
    );
    await expect(page.getByRole('alert')).toHaveTextContent(
      'Rendering cancelled.',
    );
  },
};
export const InTheMix: StoryObj = {
  render: () => (
    <Demo
      start={{
        ...initial,
        comparison: { ...comparison, revealed: true, vote: 'B' },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.selectOptions(
      page.getByLabelText('Preview backing'),
      'pulse',
    );
    await userEvent.click(page.getByRole('button', { name: 'Mute backing' }));
    await expect(
      page.getByRole('button', { name: 'Mute backing' }),
    ).toHaveAttribute('aria-pressed', 'true');
  },
};
export const Preference: StoryObj = {
  render: () => (
    <Demo
      start={{
        ...initial,
        comparison: { ...comparison, revealed: true, vote: 'B' },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(page.getByText('Remember this choice'));
    await userEvent.type(page.getByLabelText('Reason'), 'Clear attack');
    await userEvent.click(
      page.getByRole('button', { name: 'Save preference' }),
    );
    await userEvent.click(page.getByText('Saved preferences and notes (1)'));
    await expect(page.getByLabelText('Choice')).toHaveValue('B');
    await userEvent.click(page.getByRole('button', { name: 'Forget' }));
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByRole('button', { name: 'Forget entry' }),
    );
    await expect(
      page.getByText('Saved preferences and notes (0)'),
    ).toBeVisible();
  },
};

export const Explorer: StoryObj = {
  render: () => (
    <Demo
      start={{
        ...initial,
        comparison: { ...comparison, revealed: true, vote: 'A' },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(page.getByText('Tone Explorer'));
    const list = within(page.getByRole('list', { name: 'Filtered sounds' }));
    await expect(list.getAllByRole('listitem')).toHaveLength(3);
    await userEvent.type(
      page.getByRole('spinbutton', { name: 'Minimum' }),
      '800',
    );
    await expect(list.getAllByRole('listitem')).toHaveLength(1);
    await expect(list.getByRole('listitem')).toHaveTextContent('1000.0');
  },
};
