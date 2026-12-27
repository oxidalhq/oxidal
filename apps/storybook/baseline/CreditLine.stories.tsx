// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

import { FocusNavigation } from '../../../packages/ui/src/patterns/focus-navigation';
import { AppCredit, AppFooter } from '../../web/src/AppFooter';

const DEVICES = [
  { name: 'Laptop', width: 1280, height: 800 },
  { name: 'BOOX, upright', width: 930, height: 1240 },
  { name: 'Z Fold 4, open', width: 690, height: 829 },
  { name: 'iPhone XR, upright', width: 414, height: 896 },
  { name: 'iPhone XR, on its side', width: 896, height: 414 },
  { name: 'iPhone 16, upright', width: 393, height: 852 },
  { name: 'Z Fold 4, cover', width: 345, height: 883 },
];

/** The app's own top bar and credit line around an empty Rig. */
function Screen({ preset }: { preset: string }) {
  return (
    <div className="h-dvh bg-background text-foreground">
      <FocusNavigation
        identity={null}
        actions={null}
        extras={null}
        health={null}
        onNavigate={() => {}}
        onSearch={() => {}}
        muted={false}
        onMute={() => {}}
        menu={[]}
        presetName={preset}
        credit={<AppCredit />}
      />
      {/* Where the Rig's own controls end above the bottom edge. */}
      <div className="fixed inset-x-2 bottom-[22px] flex h-11 items-center justify-center rounded-xl border border-border bg-card text-xs text-muted-foreground md:bottom-7">
        Rig controls
      </div>
      <AppFooter focus />
    </div>
  );
}

/** Each frame is a page of its own, so every size rule applies as on the device. */
function Devices({ story }: { story: string }) {
  return (
    <div
      // Wider than most screens on purpose, so it scrolls sideways.
      data-slot="scroll-area"
      tabIndex={0}
      role="region"
      aria-label="Every device"
      className="grid justify-items-start gap-8 overflow-x-auto bg-muted p-6 text-foreground"
    >
      {DEVICES.map(({ name, width, height }) => (
        <figure key={name} className="m-0 grid gap-2">
          <figcaption className="text-sm">
            <strong>{name}</strong> · {width} × {height}
          </figcaption>
          <iframe
            title={name}
            src={`iframe.html?viewMode=story&id=focus-experience-credit-line--${story}`}
            width={width}
            height={height}
            className="rounded-xl border border-border bg-background"
          />
        </figure>
      ))}
    </div>
  );
}

const meta: Meta = {
  title: 'Focus/Experience/Credit line',
  parameters: { layout: 'fullscreen' },
};
export default meta;

/**
 * Beside the logo on a laptop, tablet or open Fold. One plain line under the
 * controls on a phone, upright or on its side.
 */
export const EveryDevice: StoryObj = {
  render: () => <Devices story="one-screen" />,
};

/** The preset name keeps its room: the credit shows in full or not at all. */
export const EveryDeviceLongName: StoryObj = {
  name: 'Every device, long preset name',
  render: () => <Devices story="long-name" />,
};

const shown = (element: Element | null) =>
  !!element && element.getClientRects().length > 0;

export const OneScreen: StoryObj = {
  render: () => <Screen preset="All-Night Atlas" />,
  play: async ({ canvasElement }) => {
    const credit = canvasElement.querySelector('[data-slot=product-credit]');
    const footer = canvasElement.querySelector('[data-slot=product-footer]');
    const beside = window.innerWidth >= 680 && window.innerHeight >= 561;
    await expect(shown(credit)).toBe(beside);
    await expect(shown(footer)).toBe(!beside);
    if (!beside) {
      await expect(footer!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        window.innerHeight,
      );
      return;
    }
    const name = within(canvasElement).getByText('All-Night Atlas');
    const box = credit!.getBoundingClientRect();
    const text = name.getBoundingClientRect();
    await expect(box.right <= text.left || box.bottom <= text.top).toBe(true);
  },
};

export const LongName: StoryObj = {
  render: () => (
    <Screen preset="Cathedral Ambient Lead with Long Trails and Octave Shimmer" />
  ),
};
