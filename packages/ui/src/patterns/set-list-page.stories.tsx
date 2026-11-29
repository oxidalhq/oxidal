import type { Meta, StoryObj } from '@storybook/react-vite';

import { type SetListEntry, SetListPage } from './set-list-page';

/**
 * A draft for the Set list page, for review: one heading, two actions in
 * view and the rest in a menu, one card when the list is empty, and a starter
 * that adds the whole list with each sound's missing tones or pack marked on
 * its own row. Not used by the app until approved.
 */
const meta: Meta = {
  title: 'Patterns/Set list page (draft)',
  parameters: { layout: 'padded' },
};
export default meta;

const noop = () => {};
const page = (entries: SetListEntry[]) => (
  <SetListPage
    entries={entries}
    onAddStarter={noop}
    onAddPresets={noop}
    onPlaySet={noop}
    onPlayEntry={noop}
    onFix={noop}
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
