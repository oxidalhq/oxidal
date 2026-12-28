// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretDown } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '../components/ui/dialog';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Switch } from '../components/ui/switch';
import { Caption, Label } from '../components/ui/text';
import { cn } from '../lib/cn';

const rigs = ['Stereo Crunch Verb', 'AI - One I Love Match', 'Glass Clean'];

/** Every choice has an answer already, so Start works at once. */
function Reamp({ track }: { track?: string }) {
  const [open, setOpen] = useState(true);
  const [rig, setRig] = useState(rigs[0]!);
  const [hear, setHear] = useState(true);
  const [more, setMore] = useState(false);
  const [level, setLevel] = useState('live');
  const [tail, setTail] = useState('2');
  const [started, setStarted] = useState(false);
  const live = rig === rigs[0];
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
      <Button onClick={() => setOpen(true)}>Play through a preset</Button>
      {started && !open && (
        <p role="status">Playing your riff through {rig}…</p>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title="Play this riff through a preset" />
          <DialogBody className="grid gap-5">
            <p className="text-sm text-muted-foreground">
              Steinberger riff · 0:09 · recorded dry. The result is saved as “
              {rig}”.
            </p>
            <div className="grid gap-1">
              <Label>Preset</Label>
              <Select value={rig} onValueChange={setRig}>
                <SelectTrigger aria-label="Preset">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {rigs.map((name, i) => (
                    <SelectItem key={name} value={name}>
                      {name + (i ? '' : ' (playing now)')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {live ? (
              <label className="flex items-center justify-between gap-4">
                <span className="grid">
                  <span className="font-medium">Hear it now</span>
                  <Caption as="span">
                    {track
                      ? `Stops “${track}”. Your guitar is silent until the riff ends.`
                      : 'Your guitar is silent until the riff ends.'}
                  </Caption>
                </span>
                <Switch
                  aria-label="Hear it now"
                  checked={hear}
                  onCheckedChange={setHear}
                />
              </label>
            ) : (
              <Caption>
                This runs silently in the background, so you can keep playing.
              </Caption>
            )}
            <div className="grid gap-4">
              <button
                type="button"
                aria-expanded={more}
                onClick={() => setMore(!more)}
                className="flex min-h-touch items-center gap-2 justify-self-start text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring"
              >
                More options
                <CaretDown
                  aria-hidden
                  className={cn('transition-transform', more && 'rotate-180')}
                />
              </button>
              {more && (
                <>
                  <div className="grid gap-1">
                    <Label>Guitar level</Label>
                    <SegmentedControl
                      aria-label="Guitar level"
                      value={level}
                      onValueChange={setLevel}
                    >
                      <Segment value="live">Like my live guitar</Segment>
                      <Segment value="raw">As recorded</Segment>
                    </SegmentedControl>
                  </div>
                  <div className="grid gap-1">
                    <Label>Let echoes ring out for</Label>
                    <SegmentedControl
                      aria-label="Let echoes ring out for"
                      value={tail}
                      onValueChange={setTail}
                    >
                      {['0', '1', '2', '5', '10'].map((s) => (
                        <Segment key={s} value={s}>
                          {s} s
                        </Segment>
                      ))}
                    </SegmentedControl>
                  </div>
                </>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setStarted(true);
                setOpen(false);
              }}
            >
              Start
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}

export default {
  title: 'Focus/Rehearsal/Play a riff through a preset',
  parameters: { layout: 'fullscreen' },
  render: () => <Reamp />,
} satisfies Meta;

export const PlayingNow: StoryObj = {};

/** A playing track is stopped for the player instead of refusing to start. */
export const TrackPlaying: StoryObj = {
  render: () => <Reamp track="Harbour Lights" />,
};

/** Start is ready without choosing anything. */
export const JustStart: StoryObj = {
  play: async () => {
    const page = within(document.body);
    await userEvent.click(await page.findByRole('button', { name: 'Start' }));
    await expect(await page.findByRole('status')).toHaveTextContent(
      'Stereo Crunch Verb',
    );
  },
};
