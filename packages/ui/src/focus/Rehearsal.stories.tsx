// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  Guitar,
  Pause,
  Play,
  Repeat,
  SpeakerHigh,
  Waveform,
} from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { expect } from 'storybook/test';

import './rehearsal.css';
import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import { Title } from '../components/ui/text';

const chords = ['Em', 'C', 'G', 'D'];
const scopes = {
  guitar: {
    title: 'Guitar EQ',
    detail: 'Solo scene · Guitar only',
    icon: Guitar,
  },
  room: {
    title: 'Venue EQ',
    detail: 'Whole mix · Guitar and backing',
    icon: SpeakerHigh,
  },
};
type Scope = keyof typeof scopes;
const db = (value: number) => (value > 0 ? '+' : '') + value + ' dB';

function Passage() {
  const [playing, setPlaying] = useState(false);
  const [second, setSecond] = useState(0);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(
      () => setSecond((s) => (s + 1) % 16),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [playing]);
  return (
    <section className="passage" aria-label="Chorus loop">
      <Button
        variant="outline"
        size="icon"
        onClick={() => setPlaying(!playing)}
        aria-label={playing ? 'Pause loop' : 'Play loop'}
      >
        {playing ? <Pause weight="fill" /> : <Play weight="fill" />}
      </Button>
      <div>
        <strong>Chorus</strong>
        <small>
          <Repeat aria-hidden /> 01:{String(second + 12).padStart(2, '0')}
        </small>
      </div>
      <ol aria-label="Chord sheet">
        {chords.map((chord, i) => (
          <li
            key={chord}
            aria-current={Math.floor(second / 4) === i ? 'step' : undefined}
          >
            {chord}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Rehearsal() {
  const [muted, setMuted] = useState(false);
  const [scope, setScope] = useState<Scope>('guitar');
  const [mids, setMids] = useState({ guitar: 0, room: 0 });
  const selected = scopes[scope];
  function block(id: Scope) {
    const { title, icon: Icon } = scopes[id];
    return (
      <Button
        variant="outline"
        className={'eq-' + id}
        onClick={() => setScope(id)}
        aria-pressed={scope === id}
      >
        <Icon size={24} aria-hidden />
        <strong>{title}</strong>
        <small>Mid {db(mids[id])}</small>
      </Button>
    );
  }
  return (
    <main className="rehearsal">
      <header>
        <div>
          <small>02 / Solo scene</small>
          <Title>Midnight Run</Title>
        </div>
        <small>Silent demo</small>
      </header>
      <div
        className="rehearsal-map"
        role="group"
        aria-label="Guitar and backing feed Venue EQ"
      >
        {block('guitar')}
        <section aria-label="Backing track">
          <Waveform size={24} aria-hidden />
          <strong>Backing</strong>
          <Button
            variant="outline"
            onClick={() => setMuted(!muted)}
            aria-pressed={muted}
            aria-label={muted ? 'Guitar muted' : 'Mute guitar stem'}
          >
            {muted ? 'Guitar muted' : 'Mute guitar'}
          </Button>
        </section>
        <div className="rehearsal-join" aria-hidden="true" />
        {block('room')}
      </div>
      <aside aria-label="Pinned controls">
        <div className="rehearsal-bank">
          <div>
            <strong>{selected.title}</strong>
            <p>{selected.detail}</p>
          </div>
          <Button
            variant="outline"
            disabled={!mids[scope]}
            onClick={() => setMids({ ...mids, [scope]: 0 })}
          >
            Reset mids
          </Button>
          <Slider
            className="col-span-full"
            label="Mid · 800 Hz"
            min={-12}
            max={12}
            step={0.5}
            value={[mids[scope]]}
            readout={db(mids[scope])}
            aria-valuetext={db(mids[scope])}
            onValueChange={([next]) => {
              if (next !== undefined)
                setMids((previous) => ({ ...previous, [scope]: next }));
            }}
          />
        </div>
        <Passage />
      </aside>
    </main>
  );
}
const meta = {
  id: 'experience-rehearsal',
  title: 'Focus/Rehearsal/Playing along',
  component: Rehearsal,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Rehearsal>;
export default meta;
export const Chorus: StoryObj<typeof meta> = {};
export const CheckScopes: StoryObj<typeof meta> = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Play loop' }));
    await userEvent.click(
      canvas.getByRole('button', { name: 'Mute guitar stem' }),
    );
    await userEvent.click(canvas.getByRole('button', { name: /Venue EQ/ }));
    await expect(canvas.getByText(/Whole mix/)).toBeVisible();
    canvas.getByRole('slider').focus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    await userEvent.click(canvas.getByRole('button', { name: /Guitar EQ/ }));
    await expect(canvas.getByRole('slider')).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
    await expect(
      canvas.getByRole('button', { name: /Venue EQ/ }),
    ).toHaveTextContent('-1 dB');
    await expect(
      canvas.getByRole('button', { name: 'Guitar muted' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(canvas.getByRole('button', { name: 'Pause loop' }));
  },
};
