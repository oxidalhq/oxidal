// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CornersIn, CornersOut, Minus, Plus, Sun } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from '../components/ui/dialog';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import {
  savedTunerSize,
  TUNER_SIZE_WINDOW,
  tunerFullScreenStyle,
  tunerSizeClasses,
  tunerSizes,
  tunerSizeStyle,
} from '../lib/tuner-sizes';
import { useMedia } from '../lib/use-media';
import { TunerFace } from '../widgets/tuner-face';
import { TunerSizeControl } from './tuner-size';

/**
 * The tuner dialog and its sizes. On a screen at least 1024 px wide it opens
 * Large and can be Small, Medium, Large or XL; every size shrinks to fit a low
 * window. Phones, upright tablets and full screen have no size choice. Full
 * screen on a wide screen makes the dial as large as the window allows.
 */
const meta: Meta = {
  id: 'patterns-tuner-size',
  title: 'Shared/Widgets/Tuner size',
  parameters: {
    layout: 'fullscreen',
    viewport: {
      options: {
        smallLaptop: {
          name: 'Small laptop window',
          styles: { width: '1024px', height: '600px' },
        },
        desktop: {
          name: 'Desktop',
          styles: { width: '1440px', height: '900px' },
        },
        iphoneXr: {
          name: 'iPhone XR',
          styles: { width: '414px', height: '896px' },
        },
      },
    },
  },
};
export default meta;
type Story = StoryObj;

function TunerDialog({ startFull = false }: { startFull?: boolean }) {
  const [full, setFull] = useState(startFull);
  const [size, setSize] = useState(() => savedTunerSize(null));
  const [sound, setSound] = useState('mute');
  const wide = useMedia(TUNER_SIZE_WINDOW);
  const sized = wide && !full;
  return (
    <Dialog open>
      <DialogContent
        size="lg"
        aria-describedby={undefined}
        className={
          full
            ? `${tunerSizeClasses.fullScreen} ${tunerSizeClasses.fullScreenNight}`
            : sized
              ? tunerSizeClasses.dialog
              : undefined
        }
        style={
          !wide ? undefined : full ? tunerFullScreenStyle : tunerSizeStyle(size)
        }
      >
        <DialogHeader title="Tuner" closeLabel="Close dialog" />
        <DialogBody className="min-h-0">
          <div
            className={`grid min-w-0 gap-4 ${wide ? tunerSizeClasses.content : ''}`}
          >
            <TunerFace
              className={wide ? tunerSizeClasses.face : undefined}
              precision
              note={40}
              cents={-3.4}
              frequency={82.25}
            />
            <div className="flex flex-wrap items-center justify-center gap-2">
              <SegmentedControl
                aria-label="Tuner monitoring"
                value={sound}
                onValueChange={setSound}
              >
                <Segment value="mute">Mute</Segment>
                <Segment value="hear">Hear sound</Segment>
              </SegmentedControl>
              <div
                className="inline-flex items-center gap-2 font-mono text-sm tabular-nums"
                role="group"
                aria-label="Reference pitch"
              >
                <Button variant="outline" aria-label="Lower reference pitch">
                  <Minus aria-hidden="true" />
                </Button>
                <span>A4 440</span>
                <Button variant="outline" aria-label="Raise reference pitch">
                  <Plus aria-hidden="true" />
                </Button>
              </div>
              <Button variant="outline">
                <Sun aria-hidden="true" />
                Day look
              </Button>
              <Button
                variant="outline"
                aria-pressed={full}
                onClick={() => setFull(!full)}
              >
                {full ? (
                  <CornersIn aria-hidden="true" />
                ) : (
                  <CornersOut aria-hidden="true" />
                )}
                {full ? 'Smaller' : 'Full screen'}
              </Button>
              {sized && (
                <TunerSizeControl value={size} onValueChange={setSize} />
              )}
            </div>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

const openDialog = (canvasElement: HTMLElement) =>
  within(canvasElement.ownerDocument.body).findByRole('dialog', {
    name: 'Tuner',
  });

/** Nothing scrolls, and the dial, its text and every control are in view. */
async function expectAllInView(dialog: HTMLElement) {
  const body = dialog.querySelector('[data-slot=dialog-body]')!;
  await expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight);
  await expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
  const frame = dialog.getBoundingClientRect();
  await expect(frame.top).toBeGreaterThanOrEqual(0);
  await expect(frame.bottom).toBeLessThanOrEqual(window.innerHeight);
  await expect(frame.left).toBeGreaterThanOrEqual(0);
  await expect(frame.right).toBeLessThanOrEqual(window.innerWidth);
  const face = dialog
    .querySelector('[data-slot=tuner]')!
    .getBoundingClientRect();
  const line = within(dialog).getByRole('meter').getBoundingClientRect();
  await expect(line.bottom).toBeLessThanOrEqual(face.bottom);
  for (const control of dialog.querySelectorAll(
    '[data-slot=dialog-body] button',
  )) {
    const box = control.getBoundingClientRect();
    await expect(box.top).toBeGreaterThanOrEqual(face.bottom);
    await expect(box.bottom).toBeLessThanOrEqual(frame.bottom);
    await expect(box.left).toBeGreaterThanOrEqual(frame.left);
    await expect(box.right).toBeLessThanOrEqual(frame.right);
  }
}

const dialHeight = (dialog: HTMLElement) =>
  within(dialog)
    .getByLabelText('Detected note')
    .closest('svg')!
    .getBoundingClientRect().height;

export const Sizes: Story = {
  name: 'Tuner sizes on a desktop',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  render: () => <TunerDialog />,
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement);
    const sizes = within(
      await within(dialog).findByRole('radiogroup', { name: 'Tuner size' }),
    );
    await expect(sizes.getByRole('radio', { name: 'Large' })).toBeChecked();
    let width = 0;
    let dial = 0;
    for (const name of Object.keys(tunerSizes)) {
      const choice = sizes.getByRole('radio', { name });
      await userEvent.click(choice);
      await waitFor(() => expect(choice).toBeChecked());
      await expectAllInView(dialog);
      await expect(dialog.offsetWidth).toBeGreaterThan(width);
      await expect(dialHeight(dialog)).toBeGreaterThan(dial);
      width = dialog.offsetWidth;
      dial = dialHeight(dialog);
    }
    // By keyboard: Tab reaches the chosen size, the arrows move, Enter chooses.
    const large = sizes.getByRole('radio', { name: 'Large' });
    within(dialog).getByRole('button', { name: 'Full screen' }).focus();
    await userEvent.tab();
    await expect(sizes.getByRole('radio', { name: 'XL' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    await waitFor(() => expect(large).toHaveFocus());
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(large).toBeChecked());
  },
};

export const SmallLaptop: Story = {
  name: 'Tuner sizes in a small laptop window',
  globals: { viewport: { value: 'smallLaptop', isRotated: false } },
  render: () => <TunerDialog />,
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement);
    const sizes = within(
      await within(dialog).findByRole('radiogroup', { name: 'Tuner size' }),
    );
    for (const name of ['Small', 'Medium', 'XL', 'Large']) {
      const choice = sizes.getByRole('radio', { name });
      await userEvent.click(choice);
      await waitFor(() => expect(choice).toBeChecked());
      await expectAllInView(dialog);
    }
  },
};

const measures = (dialog: HTMLElement) => {
  const line = within(dialog).getByRole('meter');
  const readout = within(dialog).getByText(/82\.25 Hz/);
  return [
    dialHeight(dialog),
    parseFloat(getComputedStyle(readout).fontSize),
    parseFloat(getComputedStyle(line).fontSize),
    line.offsetWidth,
  ];
};

/** Full screen beats XL in the same window, and everything stays in view. */
const fullScreenBeatsXL: Story['play'] = async ({ canvasElement }) => {
  const dialog = await openDialog(canvasElement);
  const inside = within(dialog);
  await expect(inside.queryByText('Tuner size')).toBeNull();
  await userEvent.click(inside.getByRole('button', { name: 'Smaller' }));
  const xl = await inside.findByRole('radio', { name: 'XL' });
  await userEvent.click(xl);
  await waitFor(() => expect(xl).toBeChecked());
  const before = measures(dialog);
  await userEvent.click(inside.getByRole('button', { name: 'Full screen' }));
  await waitFor(() => expect(inside.queryByText('Tuner size')).toBeNull());
  await expectAllInView(dialog);
  const after = measures(dialog);
  for (const [index, size] of after.entries())
    await expect(size).toBeGreaterThan(before[index]!);
};

export const FullScreen: Story = {
  name: 'Full screen on a desktop',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  render: () => <TunerDialog startFull />,
  play: fullScreenBeatsXL,
};

export const FullScreenSmallLaptop: Story = {
  name: 'Full screen in a small laptop window',
  globals: { viewport: { value: 'smallLaptop', isRotated: false } },
  render: () => <TunerDialog startFull />,
  play: fullScreenBeatsXL,
};

export const Phone: Story = {
  name: 'Phone, no size choice',
  globals: { viewport: { value: 'iphoneXr', isRotated: false } },
  render: () => <TunerDialog />,
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement);
    await expect(within(dialog).queryByText('Tuner size')).toBeNull();
    await expectAllInView(dialog);
  },
};
