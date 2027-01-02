// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { IdStep, RigBlockVM } from '../rigChain';
import { RouteTree } from './RouteTree';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

// Comp → split A (Clean | Dirt → split B (2a | dry) | dry) → Reverb.
const route: IdStep[] = [
  'comp',
  {
    split: 'split-a',
    merge: 'merge-a',
    gains: [1, 0.8, 0.5],
    rightGains: [1, 0.4, 0.5],
    branches: [
      ['ac30', 'cab'],
      [
        'muff',
        {
          split: 'split-b',
          merge: 'merge-b',
          gains: [1, 1],
          branches: [['magnatone'], []],
        },
      ],
      [],
    ],
  },
  'reverb',
];
const tiles = (id: string): RigBlockVM[] => [
  { id: `${id}::`, label: id, kind: 'lv2', on: id !== 'cab', face: null },
];

it('draws a split as stacked paths with captions, and an empty path asks for an effect', () => {
  const add = vi.fn();
  render(
    <RouteTree route={route} tiles={tiles} onSelect={() => {}} onAdd={add} />,
  );
  const chain = screen.getByRole('group', { name: 'Signal chain' });
  expect(chain.textContent).toMatch(
    /^IN.*comp.*Path 1 · 0.0 dB · Centre.*ac30.*cab.*Path 2 · -1.9 dB · 50% left.*muff.*Path 1 · 0.0 dB · Centre.*magnatone.*Path 2 · 0.0 dB · Centre.*Add effect.*Path 3 · -6.0 dB · Centre.*Add effect.*reverb.*OUT$/,
  );
  // No gaps without an editor.
  expect(screen.queryByRole('button', { name: /^Add or split/ })).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Add effect to path 2 of path 2' }),
  );
  expect(add).toHaveBeenCalledWith({ split: 'split-b', path: 1, index: 0 });
});

it('shows the Map cards and their pictures on the Focus Rig', () => {
  localStorage.setItem('oxidal.focus.capture-artwork', 'on');
  const { container } = render(
    <RouteTree
      route={['comp', 'reverb']}
      tiles={(id) =>
        tiles(id).map((tile) => ({
          ...tile,
          brand: 'lv2' as const,
          type: 'Dynamics',
          drawing: 'comp' as const,
        }))
      }
      pins={[{ id: 'reverb::' }]}
      onSelect={() => {}}
    />,
  );
  expect(container.querySelectorAll('[data-art="lv2"]')).toHaveLength(2);
  expect(screen.getByLabelText('Pinned 1')).toBeInTheDocument();
});

it('puts a + in every allowed gap, naming its place', () => {
  const gap = vi.fn();
  render(
    <RouteTree
      route={route}
      tiles={tiles}
      onSelect={() => {}}
      gaps={(at) => at.split !== 'split-b'}
      onGap={gap}
    />,
  );
  // Top: 4 gaps; split A: 3 + 3 (a dry path has none); split B: none.
  expect(screen.getAllByRole('button', { name: /^Add or split/ })).toHaveLength(
    10,
  );
  // Every path fills the widest split lane so short paths keep their line to
  // the join bus. Gaps reserve enough room for the arrow and + target.
  for (const line of screen
    .getByRole('group', { name: 'Signal chain' })
    .querySelectorAll('[data-line]'))
    expect(line).toHaveClass('justify-self-stretch');
  for (const path of screen
    .getByRole('group', { name: 'Signal chain' })
    .querySelectorAll('.route-path'))
    expect(path).toHaveClass('w-full', 'gap-2', 'py-1');
  for (const label of screen
    .getByRole('group', { name: 'Signal chain' })
    .querySelectorAll('[data-path-label]'))
    expect(label).toHaveClass('ml-3');
  expect(
    screen
      .getByRole('button', {
        name: 'Add or split on path 1 at position 2',
      })
      .closest('.route-link'),
  ).toHaveClass('w-20', 'before:absolute');
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Add or split on path 1 at position 2',
    }),
  );
  expect(gap).toHaveBeenCalledWith({ split: 'split-a', path: 0, index: 1 });
});

it('keeps effect insertion beside free NAM slots on parallel paths', () => {
  const gap = vi.fn();
  const slot = vi.fn();
  render(
    <RouteTree
      route={[
        {
          split: 'parallel',
          merge: 'merge',
          gains: [1, 1],
          branches: [['nam'], ['nam-two', 'chorus']],
        },
      ]}
      tiles={(id) =>
        id.startsWith('nam')
          ? [...tiles(id), { ...tiles(`${id}-slot`)[0]!, empty: true }]
          : tiles(id)
      }
      onSelect={() => {}}
      onSlot={slot}
      gaps={() => true}
      onGap={gap}
    />,
  );
  // A native free slot must not hide either the end-of-path effect action
  // or the action between the native chain and a following LV2 effect.
  for (const path of [1, 2]) {
    fireEvent.click(
      screen.getByRole('button', {
        name: `Add or split on path ${path} at position 2`,
      }),
    );
  }
  expect(gap.mock.calls).toEqual([
    [{ split: 'parallel', path: 0, index: 1 }],
    [{ split: 'parallel', path: 1, index: 1 }],
  ]);
  expect(slot).not.toHaveBeenCalled();
});

it('moves a focused block with Alt+arrow keys, only when it can move', () => {
  const key = vi.fn();
  render(
    <RouteTree
      route={route}
      tiles={tiles}
      onSelect={() => {}}
      movable={(id) => id !== 'comp'}
      onKey={key}
    />,
  );
  fireEvent.keyDown(screen.getByRole('button', { name: /^muff(?: lv2)?$/ }), {
    key: 'ArrowUp',
    altKey: true,
  });
  fireEvent.keyDown(screen.getByRole('button', { name: /^muff(?: lv2)?$/ }), {
    key: 'ArrowRight',
  });
  fireEvent.keyDown(screen.getByRole('button', { name: 'comp lv2' }), {
    key: 'ArrowRight',
    altKey: true,
  });
  expect(key.mock.calls).toEqual([['muff', 'up']]);
});

it('names scene lanes and the sounding scene', () => {
  const scenes: IdStep[] = [
    {
      split: 'scene-input',
      merge: 'scene',
      gains: [1, 0],
      branches: [['clean'], ['lead', 'echo']],
    },
  ];
  render(
    <RouteTree
      route={scenes}
      tiles={tiles}
      onSelect={() => {}}
      scenes={{
        split: 'scene-input',
        names: ['Clean', 'Lead'],
        sounding: 1,
      }}
    />,
  );
  const lead = screen.getByRole('group', { name: 'Scene 2 Lead, sounding' });
  expect(within(lead).getByRole('button', { name: 'echo lv2' })).toBeVisible();
  expect(screen.getByRole('group', { name: 'Scene 1 Clean' })).toHaveAttribute(
    'data-dim',
  );
});

it('reads as a numbered list with path labels and buttons only on E-paper', () => {
  const select = vi.fn();
  const add = vi.fn();
  render(
    <RouteTree
      route={route}
      tiles={tiles}
      list
      selected="muff::"
      onSelect={select}
      gaps={() => true}
      onGap={() => {}}
      onAdd={add}
    />,
  );
  const list = screen.getByRole('list', { name: 'Chain as a list' });
  expect(list.querySelector('[data-node="muff"] button')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(list.textContent).toMatch(
    /comp.*Split, 3 paths.*Path 1.*\(0.0 dB, Centre\).*ac30.*cab \(off\).*Path 2.*\(-1.9 dB, 50% left\).*muff.*Split, 2 paths.*Path 3.*reverb.*Add effect at the end/,
  );
  expect(
    screen.getByRole('button', { name: /^muff(?: lv2)?$/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'reverb' }));
  expect(select).toHaveBeenCalledWith('reverb::');
  fireEvent.click(
    within(list).getAllByRole('button', { name: 'Add effect to path 3' })[0]!,
  );
  expect(add).toHaveBeenCalledWith({ split: 'split-a', path: 2, index: 0 });
});

it('runs a split side by side on a phone in Focus, and stacks it in Classic', () => {
  const wide = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: query.includes('max-width'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  try {
    const onKey = vi.fn();
    const chain = () => screen.getByRole('group', { name: 'Signal chain' });
    const press = () =>
      fireEvent.keyDown(screen.getByRole('button', { name: /muff/ }), {
        key: 'ArrowRight',
        altKey: true,
      });
    const props = { route, tiles, onSelect: () => {}, onKey };
    const { rerender } = render(
      <RouteTree {...props} movable={() => true} pins={[]} />,
    );
    expect(chain()).toHaveAttribute('data-fork');
    // The next path is to the right, so Alt+Right moves there.
    press();
    expect(onKey).toHaveBeenLastCalledWith('muff', 'down');
    rerender(<RouteTree {...props} movable={() => true} />);
    expect(chain()).not.toHaveAttribute('data-fork');
    press();
    expect(onKey).toHaveBeenLastCalledWith('muff', 'right');
  } finally {
    window.matchMedia = wide;
  }
});

it('marks the paths a scene leaves silent, and how far the split line plays', () => {
  const levels = (gains: number[], heard = true) => {
    const { container, unmount } = render(
      <RouteTree
        route={[
          {
            split: 'amps',
            merge: 'amps-merge',
            gains,
            branches: gains.map((_, path) => [`amp-${path}`]),
          },
        ]}
        tiles={(id) => {
          const plays = gains[Number(id.slice(4))] !== 0;
          return tiles(id).map((tile) => ({
            ...tile,
            heard: plays ? heard || undefined : false,
          }));
        }}
        onSelect={() => {}}
      />,
    );
    const paths = [...container.querySelectorAll('.route-path')].map(
      (path) =>
        path.getAttribute('data-carries') ??
        (path.hasAttribute('data-resting') ? 'silent' : 'plays'),
    );
    const scene = !!container.querySelector('[data-scene-plays]');
    const blocks = container.querySelectorAll('[data-node][data-resting]');
    unmount();
    return { paths, scene, silent: blocks.length };
  };
  // The line from the middle crosses the second path to reach the first.
  expect(levels([1, 0, 0, 0, 0])).toEqual({
    paths: ['plays', 'all', 'left', 'silent', 'silent'],
    scene: true,
    silent: 4,
  });
  expect(levels([1, 0, 1]).paths).toEqual(['plays', 'all', 'plays']);
  expect(levels([0, 0, 1]).paths).toEqual(['silent', 'right', 'plays']);
  // Without a scene an off path is still silent, and nothing is coloured.
  expect(levels([1, 0], false)).toEqual({
    paths: ['plays', 'silent'],
    scene: false,
    silent: 1,
  });
});
