// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ListNumbers, MusicNotes, Stack } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import { ActionRow } from '../components/ui/form-layout';
import { Caption } from '../components/ui/text';
import { closeTool, layoutOf, placeOf, showTool } from '../lib/dock-layout';
import { DockPlayer } from '../patterns/dock-player';
import { type DockTool, DockZones, ZenButton } from '../patterns/dock-zones';
import { EdgeLanes } from '../patterns/edge-lanes';
import { FocusNavigation } from '../patterns/focus-navigation';
import { LibraryList } from '../patterns/library-list';
import {
  type StemControls,
  StemMixer,
  type StemRole,
} from '../widgets/stem-strip';

function useRehearsalStems() {
  const initial = { level: 0, muted: false, solo: false };
  const [stems, setStems] = useState<Record<StemRole, StemControls>>({
    vocals: initial,
    drums: initial,
    bass: initial,
    guitar: initial,
    piano: initial,
    other: initial,
  });
  return (
    <StemMixer
      stems={stems}
      onChange={(role, next) =>
        setStems((current) => ({ ...current, [role]: next }))
      }
    />
  );
}

const meta: Meta = {
  id: 'focus-experience-dock',
  title: 'Focus/Experience/Tool placement',
  parameters: { layout: 'fullscreen' },
};
export default meta;

function FocusDockExample({
  folded = false,
  restAfter,
  open = false,
  autoHide = false,
}: {
  folded?: boolean;
  restAfter?: number;
  open?: boolean;
  autoHide?: boolean;
} = {}) {
  const mixer = useRehearsalStems();
  const [expanded, setExpanded] = useState(false);
  const focusTools: DockTool[] = [
    {
      id: 'player',
      title: 'Player',
      icon: <MusicNotes />,
      content: (
        <DockPlayer
          expanded={expanded}
          onExpandedChange={setExpanded}
          compact={<Caption>Evening show · 3:42</Caption>}
          full={
            <>
              <strong>Evening show · 3:42</strong>
              <label className="grid gap-2">
                Track level
                <input type="range" defaultValue="75" />
              </label>
              {mixer}
            </>
          }
        />
      ),
    },
    {
      id: 'setlist',
      title: 'Set list',
      icon: <ListNumbers />,
      content: <Caption>Tonight’s set list.</Caption>,
    },
    {
      id: 'library',
      title: 'Library',
      icon: <Stack />,
      content: <Caption>Search and browse installed sounds.</Caption>,
    },
  ];

  const [layout, setLayout] = useState(() =>
    folded
      ? layoutOf(
          { left: ['library', 'setlist'], right: ['player'] },
          { left: { collapsed: true }, right: { collapsed: true } },
        )
      : autoHide
        ? layoutOf(
            { left: ['setlist', 'library'], right: ['player'] },
            { left: { autoHide: true, collapsed: true } },
          )
        : open
          ? layoutOf({ left: ['setlist', 'library'], right: ['player'] })
          : layoutOf({}),
  );
  return (
    <div className="h-dvh bg-background text-foreground">
      <DockZones
        focus
        tools={focusTools}
        layout={layout}
        onLayout={setLayout}
        restAfter={restAfter}
      >
        {({ bottom }) => (
          <>
            <div className="flex flex-wrap gap-2 p-3" aria-label="Rig tools">
              {focusTools.map(({ id, title }) => (
                <Button
                  key={id}
                  variant="outline"
                  aria-pressed={placeOf(layout, id) !== 'closed'}
                  onClick={() =>
                    setLayout((current) =>
                      placeOf(current, id) === 'closed'
                        ? showTool(
                            current,
                            id,
                            id === 'player' ? 'right' : 'left',
                          )
                        : closeTool(current, id, true),
                    )
                  }
                >
                  {title}
                </Button>
              ))}
              <ZenButton />
            </div>
            <main
              className="focus-rig [container-type:size] relative flex-1 bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-[size:20px_20px]"
              aria-label="Rig canvas"
            >
              <EdgeLanes
                playing
                figureBackdrop
                figuresFrom={800}
                input={{
                  level: -18,
                  figures: [{ label: 'MIDI', value: 'STD 10' }],
                }}
                output={{
                  level: -6,
                  figures: [{ label: 'Output', value: '−6 dBFS' }],
                }}
              />
              <section
                tabIndex={-1}
                aria-label="Echo editor"
                data-place="bottom"
                className="focus-inspector absolute bottom-16 left-1/2 w-[min(780px,90%)] -translate-x-1/2 rounded-xl border bg-card p-4"
              >
                <label className="grid gap-2">
                  Echo mix
                  <input type="range" defaultValue="32" />
                </label>
              </section>
              {bottom && <div className="focus-dock">{bottom}</div>}
            </main>
          </>
        )}
      </DockZones>
    </div>
  );
}

export const FocusPlacements: StoryObj = {
  name: 'Focus tool placement and resize',
  render: () => <FocusDockExample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const open = (title: string) =>
      userEvent.click(canvas.getByRole('button', { name: title }));
    const move = async (title: string, destination: RegExp) => {
      await userEvent.click(
        canvas.getByRole('button', { name: title + ': where to keep it' }),
      );
      await userEvent.click(
        await body.findByRole('menuitem', { name: destination }),
      );
    };
    const editor = canvas.getByRole('region', { name: 'Echo editor' });
    const origin = editor.getBoundingClientRect().toJSON();
    await open('Library');
    const grip = canvas.getByRole('separator', { name: 'Left dock size' });
    await userEvent.click(grip);
    await userEvent.keyboard('{ArrowRight}');
    await expect(editor.getBoundingClientRect().toJSON()).toEqual(origin);
    const libraryTab = await canvas.findByRole('tab', { name: 'Library' });
    await expect(getComputedStyle(libraryTab).cursor).toBe('grab');
    await move('Library', /^Float/);
    const floating = await canvas.findByRole('region', {
      name: 'Library, floating',
    });
    const header = floating.querySelector('header')!;
    await expect(getComputedStyle(header).cursor).toBe('move');
    const menu = within(floating).getByRole('button', {
      name: 'Library: where to keep it',
    });
    await expect(getComputedStyle(menu).cursor).toBe('pointer');
    const resize = within(floating).getByRole('button', {
      name: 'Resize Library',
    });
    await expect(getComputedStyle(resize).cursor).toBe('nwse-resize');
    const width = floating.getBoundingClientRect().width;
    await userEvent.click(resize);
    await userEvent.keyboard('{ArrowRight}');
    await expect(floating.getBoundingClientRect().width).toBeGreaterThan(width);
    await move('Library', /^Dock bottom/);
    const originalDock = await canvas.findByRole('region', {
      name: 'Bottom dock',
    });
    await expect(
      within(originalDock).getByRole('tab', { name: 'Library' }),
    ).toBeVisible();
    await userEvent.click(
      within(originalDock).getByRole('button', {
        name: 'Minimise the bottom dock',
      }),
    );
    const bottomStrip = await canvas.findByRole('toolbar', {
      name: 'Bottom dock, folded',
    });
    const restore = within(bottomStrip).getByRole('button', {
      name: 'Open Library',
    });
    await expect(within(restore).getByText('Library')).toBeVisible();
    const box = bottomStrip.getBoundingClientRect();
    const main = canvas.getByRole('main').getBoundingClientRect();
    await expect(box.left - main.left).toBeCloseTo(main.right - box.right, 0);
    await userEvent.click(restore);
    const bottom = await canvas.findByRole('region', { name: 'Bottom dock' });
    await expect(bottom).toBeVisible();
    await open('Set list');
    await move('Set list', /^Float/);
    await open('Player');
    const setList = canvas.getByRole('region', { name: 'Set list, floating' });
    await expect(setList).toBeVisible();
    await open('Open full player');
    await open('Solo Other');
    for (const destination of [/^Dock left/, /^Float/, /^Dock bottom/]) {
      await move('Player', destination);
      await expect(
        canvas.getByRole('button', { name: 'Solo Other' }),
      ).toHaveAttribute('aria-pressed', 'true');
      const mixer = canvas.getByRole('group', { name: 'Stems' });
      await expect(mixer.scrollWidth).toBeLessThanOrEqual(
        mixer.clientWidth + 1,
      );
      await expect(within(mixer).getAllByRole('slider')).toHaveLength(6);
      await expect(
        canvas.getByRole('slider', { name: 'Track level' }),
      ).toBeVisible();
    }
    await open('Compact player');
    await expect(
      canvas.queryByRole('slider', { name: 'Track level' }),
    ).toBeNull();
    await open('Player');
    await open('Player');
    await expect(
      within(bottom).getByRole('tab', { name: 'Player' }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(editor.getBoundingClientRect().bottom).toBeLessThan(
      bottom.getBoundingClientRect().top,
    );
    await expect(setList).toBeVisible();
  },
};

export const WordmarkSpacing: StoryObj = {
  name: 'Focus wordmark spacing',
  render: () => (
    <div className="h-dvh bg-background">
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
        presetName="Warm Hour — Focus acceptance"
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const wordmark = within(canvasElement).getByRole('img', { name: 'Oxidal' });
    await expect(wordmark.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      8,
    );
    if (window.innerWidth >= 1024) {
      const header = wordmark.closest('header')!.getBoundingClientRect();
      const preset = canvasElement
        .querySelector('[data-slot="focus-preset-nav"]')!
        .getBoundingClientRect();
      await expect(
        Math.abs((preset.left + preset.right - header.left - header.right) / 2),
      ).toBeLessThan(2);
      await expect(wordmark.getBoundingClientRect().right).toBeLessThan(
        preset.left,
      );
    }
  },
};

function DockedMineExample() {
  const [query, setQuery] = useState('');
  return (
    <section
      aria-label="Library"
      className="grid w-full max-w-[27rem] gap-4 rounded-xl border bg-card p-4"
    >
      <ActionRow>
        <Button>Play to edit…</Button>
        <Button variant="outline">Edit without playing</Button>
        <Button variant="ghost">Keep in Library</Button>
      </ActionRow>
      <section aria-label="Saved rigs">
        <LibraryList
          className="gap-4"
          items={[]}
          layout="list"
          noun={['preset', 'presets']}
          empty={{ title: 'No presets yet' }}
          query={query}
          onQuery={setQuery}
          onOpen={() => {}}
          sortable
          primary={<Button>New preset</Button>}
        />
        <Button className="mt-4" variant="outline">
          Load more
        </Button>
      </section>
    </section>
  );
}

export const DockedMineSpacing: StoryObj = {
  name: 'Docked Mine button spacing',
  render: () => <DockedMineExample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = canvas.getByRole('region', { name: 'Saved rigs' });
    const create = canvas.getByRole('button', { name: 'New preset' });
    const next = canvas.getByRole('button', { name: 'Load more' });
    const gapBeforeList = () =>
      list.getBoundingClientRect().top -
      canvas
        .getByRole('button', { name: 'Keep in Library' })
        .getBoundingClientRect().bottom;
    const gapAfterList = () =>
      next.getBoundingClientRect().top -
      canvas
        .getByText('No presets yet')
        .closest('[data-slot="empty-state"]')!
        .getBoundingClientRect().bottom;
    await expect(gapBeforeList()).toBeGreaterThanOrEqual(12);
    await expect(gapAfterList()).toBeGreaterThanOrEqual(12);
    const before = create.getBoundingClientRect().toJSON();
    await userEvent.hover(create);
    await expect(create.getBoundingClientRect().toJSON()).toEqual(before);
  },
};

async function expectMeterClearance(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const input = canvas
    .getByRole('meter', { name: 'In' })
    .getBoundingClientRect();
  const output = canvas
    .getByRole('meter', { name: 'Out' })
    .getBoundingClientRect();
  for (const dock of canvas.getAllByRole('region', {
    name: /^(Left|Right) dock$/,
  })) {
    const bounds = dock.getBoundingClientRect();
    await expect(bounds.left).toBeGreaterThan(input.right);
    await expect(bounds.right).toBeLessThan(output.left);
  }
}

export const OpenEdges: StoryObj = {
  name: 'Open tools beside the meters',
  render: () => <FocusDockExample open />,
  play: async ({ canvasElement }) => {
    await expectMeterClearance(canvasElement);
    const canvas = within(canvasElement);
    for (const [name, direction] of [
      ['Left', 'ArrowRight'],
      ['Right', 'ArrowLeft'],
    ]) {
      const grip = canvas.getByRole('separator', { name: name + ' dock size' });
      grip.focus();
      await userEvent.keyboard(`{${direction}>44/}`);
      await expectMeterClearance(canvasElement);
    }
  },
};

export const FoldedEdges: StoryObj = {
  name: 'Folded tools beside the meters',
  render: () => <FocusDockExample folded />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const strip = (side: string) =>
      canvas
        .getByRole('toolbar', { name: side + ' dock, folded' })
        .getBoundingClientRect();
    const meter = (name: string) =>
      canvas.getByRole('meter', { name }).getBoundingClientRect();
    const start = meter('In').left;
    const offsets = () =>
      ['Input', 'Processing and output'].map((name, i) => {
        const box = canvas
          .queryByRole('group', { name })
          ?.getBoundingClientRect();
        if (!box) return null;
        return i === 0
          ? box.left - meter('In').right
          : meter('Out').left - box.right;
      });
    const initial = offsets();
    if (
      canvas.getByRole('main').clientWidth >= 800 &&
      window.innerHeight > 560
    ) {
      await expect(initial[0]).not.toBeNull();
      await expect(initial[0]).toBeCloseTo(initial[1]!, 0);
      await expect(initial[0]).toBeGreaterThan(
        strip('Left').right - meter('In').right,
      );
    }
    const dock = canvasElement.querySelector<HTMLElement>(
      '[data-slot="dock-zones"]',
    )!;
    const previous = dock.style.getPropertyValue('--focus-tab-scale');
    try {
      for (const scale of [1, 1.5, 2]) {
        dock.style.setProperty('--focus-tab-scale', String(scale));
        for (const side of ['Left', 'Right']) {
          const rail = canvas.getByRole('toolbar', {
            name: side + ' dock, folded',
          });
          const label = rail.querySelector('.rail-label')!;
          const rem = parseFloat(
            getComputedStyle(document.documentElement).fontSize,
          );
          await expect(
            parseFloat(getComputedStyle(label).fontSize),
          ).toBeCloseTo(0.75 * rem * scale);
          await expect(
            rail
              .querySelector('button[draggable="true"] svg')!
              .getBoundingClientRect().width,
          ).toBeCloseTo(rem * scale);
          await expect(rail.scrollWidth).toBeLessThanOrEqual(
            rail.clientWidth + 1,
          );
        }
        await expect(strip('Left').left).toBeGreaterThanOrEqual(
          meter('In').right - 1,
        );
        await expect(strip('Right').right).toBeLessThanOrEqual(
          meter('Out').left + 1,
        );
      }
    } finally {
      dock.style.setProperty('--focus-tab-scale', previous);
    }
    const library = canvas.getByRole('button', { name: 'Open Library' });
    library.focus();
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await expect(
      canvas
        .getByRole('button', { name: 'Open Set list' })
        .getBoundingClientRect().top,
    ).toBeLessThan(library.getBoundingClientRect().top);
    await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
    await expect(strip('Left').left).toBeGreaterThan(meter('In').right);
    await expect(strip('Right').right).toBeLessThan(meter('Out').left);
    const zen = canvas.getByRole('button', { name: 'Zen mode' });
    await userEvent.click(zen);
    await expect(
      canvas.queryByRole('toolbar', { name: 'Left dock, folded' }),
    ).toBeNull();
    await expect(meter('In').left).toBe(start);
    await expect(offsets()).toEqual(initial);
    await userEvent.click(zen);
    const bounds = canvas.getByRole('main').getBoundingClientRect();
    const balanced = async () => {
      const input = canvas
        .getByRole('meter', { name: 'In' })
        .getBoundingClientRect();
      const output = canvas
        .getByRole('meter', { name: 'Out' })
        .getBoundingClientRect();
      await expect(input.left).toBe(start);
      await expect(offsets()).toEqual(initial);
      await expect(input.left - bounds.left).toBeCloseTo(
        bounds.right - output.right,
        0,
      );
    };
    await balanced();
    for (const side of ['left', 'right']) {
      await userEvent.click(
        canvas.getByRole('button', { name: 'Open the ' + side + ' dock' }),
      );
      await balanced();
      await expectMeterClearance(canvasElement);
      await userEvent.click(
        canvas.getByRole('button', { name: 'Minimise the ' + side + ' dock' }),
      );
      await balanced();
    }
  },
};

/**
 * Docks left alone rest so the chain reads clearly: after a quiet spell the
 * frame and shadow fade and the contents stay readable. The pointer
 * coming near, keyboard focus or a tap wakes a dock; on a touch screen that
 * first tap only wakes it. "Keep visible" in a dock's ⋯ menu stops it
 * resting, and e-paper never rests. Here docks rest after 3 seconds; the app
 * would wait about 8.
 */
export const RestingDocks: StoryObj = {
  render: () => <FocusDockExample open restAfter={3000} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const left = await canvas.findByRole('region', { name: 'Left dock' });
    await expect(left).not.toHaveAttribute('data-resting');
    await new Promise((done) => setTimeout(done, 3400));
    await expect(left).toHaveAttribute('data-resting');
    await userEvent.hover(left);
    await expect(left).not.toHaveAttribute('data-resting');
  },
};

/**
 * Auto-hide, for quick jobs such as picking the next preset: the dock stays
 * folded to its icons, opens over the canvas when the pointer rests on them,
 * and folds again half a second after the pointer leaves, unless you are
 * typing in it or one of its menus is open. A tap opens it on touch screens.
 * Each dock's ⋯ menu chooses Keep open, Dim when idle or Auto-hide.
 */
export const AutoHideDock: StoryObj = {
  render: () => <FocusDockExample autoHide restAfter={8000} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const strip = await canvas.findByRole('toolbar', {
      name: 'Left dock, folded',
    });
    await userEvent.hover(strip);
    const dock = await canvas.findByRole('region', { name: 'Left dock' });
    await expect(dock).toBeVisible();
    await userEvent.unhover(dock);
    await new Promise((done) => setTimeout(done, 700));
    await expect(
      canvas.queryByRole('region', { name: 'Left dock' }),
    ).not.toBeInTheDocument();
    // Choosing Keep open again leaves the dock open.
    await userEvent.hover(
      await canvas.findByRole('toolbar', { name: 'Left dock, folded' }),
    );
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Set list: where to keep it' }),
    );
    await userEvent.click(
      await within(document.body).findByRole('menuitem', { name: 'Keep open' }),
    );
    await userEvent.unhover(
      await canvas.findByRole('region', { name: 'Left dock' }),
    );
    await new Promise((done) => setTimeout(done, 1500));
    await expect(
      canvas.getByRole('region', { name: 'Left dock' }),
    ).toBeVisible();
  },
};
