import { ListNumbers, MusicNotes, Stack } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import { Caption } from '../components/ui/text';
import { closeTool, layoutOf, placeOf, showTool } from '../lib/dock-layout';
import { type DockTool, DockZones } from '../patterns/dock-zones';

const meta: Meta = {
  id: 'focus-experience-dock',
  title: 'Focus/Experience/Tool placement',
  parameters: { layout: 'fullscreen' },
};
export default meta;

const focusTools: DockTool[] = [
  {
    id: 'player',
    title: 'Player',
    icon: <MusicNotes />,
    content: <Caption>Backing track and playback controls.</Caption>,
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

function FocusDockExample() {
  const [layout, setLayout] = useState(() => layoutOf({}));
  return (
    <div className="h-dvh bg-background text-foreground">
      <DockZones focus tools={focusTools} layout={layout} onLayout={setLayout}>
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
            </div>
            <main
              className="flex-1 bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-[size:20px_20px]"
              aria-label="Rig canvas"
            />
            {bottom}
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
    await open('Library');
    await move('Library', /^Float/);
    const floating = await canvas.findByRole('region', {
      name: 'Library, floating',
    });
    const width = floating.getBoundingClientRect().width;
    await userEvent.click(
      within(floating).getByRole('button', { name: 'Resize Library' }),
    );
    await userEvent.keyboard('{ArrowRight}');
    await expect(floating.getBoundingClientRect().width).toBeGreaterThan(width);
    await move('Library', /^Dock bottom/);
    const bottom = await canvas.findByRole('region', { name: 'Bottom dock' });
    await expect(
      within(bottom).getByRole('tab', { name: 'Library' }),
    ).toBeVisible();
    await open('Set list');
    await move('Set list', /^Float/);
    await open('Player');
    const setList = canvas.getByRole('region', { name: 'Set list, floating' });
    await expect(setList).toBeVisible();
    await move('Player', /^Dock bottom/);
    await open('Player');
    await open('Player');
    await expect(
      within(bottom).getByRole('tab', { name: 'Player' }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(setList).toBeVisible();
  },
};
