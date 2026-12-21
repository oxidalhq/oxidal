// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';

import { type SetListEntry, SetListPage } from './set-list-page';

/**
 * The Set list page: one heading, two actions in view and the rest in a menu,
 * one card when the list is empty, and a starter that adds the whole list with
 * each sound's missing tones or pack marked on its own row. A waiting sound
 * has no number and cannot be played; it takes its place when it is ready.
 */
const meta: Meta = {
  id: 'patterns-set-list-page',
  title: 'Classic/Stage/Set list page',
  parameters: { layout: 'padded' },
};
export default meta;

const noop = () => {};
const page = (entries: SetListEntry[]) => (
  <SetListPage
    entries={entries}
    onAddStarter={noop}
    onPlaySet={noop}
    onFix={noop}
    onRemoveWaiting={noop}
  />
);

const STARTER: [string, string][] = [
  ['Glass House', 'Clean'],
  ['Beefy Blues Stack', 'Blues'],
  ['Wide Open', 'Country'],
  ['Warm Hour', 'Jazz'],
  ['Sixteenth Chop', 'Funk'],
  ['Desert Highway', 'Classic rock'],
  ['Sunset Riff', 'Hard rock'],
  ['Twin Gallop', 'Heavy metal'],
  ['Deep Water', 'Modern metal'],
  ['Slow Weather', 'Ambient'],
  ['Studio Two Chime', 'Pop'],
  ['Velvet Hollow', 'Soul and R&B'],
  ['Basement Show', 'Punk'],
  ['Stage Bass', 'Bass'],
  ['Reed Circuit', 'Synth'],
  ['Broken Radio', 'Lo-fi'],
];
const starter = (ready: number): SetListEntry[] =>
  STARTER.map(([name, caption], i) => ({
    id: name,
    name,
    caption,
    state: i < ready ? 'ready' : i === 9 ? 'needs-pack' : 'needs-tones',
  }));

const withSaving = (): SetListEntry[] =>
  starter(6).map((e, i) =>
    i === 6 ? { ...e, state: 'getting-ready' as const } : e,
  );

export const Empty: StoryObj = { render: () => page([]) };
export const StarterJustAdded: StoryObj = {
  name: 'Starter just added: one ready',
  render: () => page(starter(1)),
};
export const Mixed: StoryObj = {
  name: 'Some ready',
  render: () => page(starter(6)),
};
export const AllReady: StoryObj = {
  name: 'All ready',
  render: () =>
    page(starter(16).map((e) => ({ ...e, state: 'ready' as const }))),
};
export const SavingOne: StoryObj = {
  name: 'One is getting ready',
  render: () => page(withSaving()),
};
