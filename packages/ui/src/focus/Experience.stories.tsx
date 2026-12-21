// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowUpRight } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Caption, Eyebrow, Title } from '../components/ui/text';
import { journeys } from './experience';

function Examples({ links }: { links: { label: string; id: string }[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {links.map(({ label, id }) => (
        <Button key={id} variant="outline" asChild>
          <a href={'./?path=/story/' + id} target="_blank" rel="noreferrer">
            {label}
            <ArrowUpRight aria-hidden />
          </a>
        </Button>
      ))}
    </div>
  );
}

const areas = [...new Set(journeys.map((item) => item.area))];

function Review() {
  const [selected, select] = useState('Shape a delay');
  const item = journeys.find((entry) => entry.name === selected)!;
  return (
    <main className="mx-auto grid max-w-6xl gap-6 p-4 sm:p-8 lg:gap-10 lg:p-12">
      <header>
        <Eyebrow>Oxidal / Experience</Eyebrow>
        <Title size="display">Classic to Focus</Title>
      </header>
      <div className="grid items-start gap-6 lg:gap-16 md:[@media(min-height:600px)]:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Player tasks">
          <div className="md:[@media(min-height:600px)]:hidden">
            <Select value={selected} onValueChange={select}>
              <SelectTrigger aria-label="Player task">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {journeys.map((entry) => (
                  <SelectItem key={entry.name} value={entry.name}>
                    {entry.area} · {entry.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="hidden gap-4 md:[@media(min-height:600px)]:grid">
            {areas.map((area) => (
              <div key={area} className="grid gap-0.5">
                <Eyebrow className="mb-1 px-3">{area}</Eyebrow>
                {journeys
                  .filter((entry) => entry.area === area)
                  .map((entry) => (
                    <Button
                      key={entry.name}
                      variant="outline"
                      className="justify-start border-transparent px-3 aria-pressed:bg-foreground aria-pressed:text-background"
                      aria-pressed={selected === entry.name}
                      onClick={() => select(entry.name)}
                    >
                      {entry.name}
                    </Button>
                  ))}
              </div>
            ))}
          </div>
        </nav>
        <article
          className="grid gap-6 md:[@media(min-height:600px)]:sticky md:[@media(min-height:600px)]:top-6"
          aria-live="polite"
        >
          <div className="grid gap-2">
            <Eyebrow>
              {item.area} / {item.name}
            </Eyebrow>
            <Title as="h2" size="lg">
              {item.title}
            </Title>
            <p className="text-lg">{item.task}</p>
          </div>
          <section className="grid gap-3 border-t border-border pt-5">
            <Eyebrow as="h3">
              Focus · {item.focus.length ? 'Interactive study' : 'Proposed'}
            </Eyebrow>
            <p>{item.proposal}</p>
            {item.focus.length > 0 && <Examples links={item.focus} />}
          </section>
          <section className="grid gap-3 border-t border-border pt-5">
            <Eyebrow as="h3">Classic examples</Eyebrow>
            <Examples links={item.classic} />
            <Eyebrow as="h3" className="mt-2">
              Shared components
            </Eyebrow>
            <Examples links={item.shared} />
          </section>
          <section className="grid gap-2 border-t border-border pt-5">
            <Eyebrow as="h3">During review</Eyebrow>
            <p>{item.question}</p>
          </section>
          <Caption>
            Examples open in a new tab. Sample data only. No device audio.
          </Caption>
        </article>
      </div>
    </main>
  );
}
const meta = {
  id: 'experience-classic-to-focus',
  title: 'Focus/Experience',
  component: Review,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Review>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Workflows: Story = {};
export const Compare: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    async function choose(name: string) {
      const select = canvas.queryByRole('combobox');
      if (select) {
        await userEvent.click(select);
        await userEvent.click(
          await within(canvasElement.ownerDocument.body).findByRole('option', {
            name: new RegExp(name),
          }),
        );
      } else await userEvent.click(canvas.getByRole('button', { name }));
    }
    await expect(
      canvas.getByRole('link', { name: 'Long chain' }),
    ).toHaveAttribute(
      'href',
      './?path=/story/rig-layouts-rig-focus--long-chain',
    );
    await choose('Tune the room');
    await expect(canvas.getByText(/Whole mix/)).toBeVisible();
    await choose('Rehearse');
    await expect(
      canvas.getByRole('link', { name: 'Try the chorus' }),
    ).toBeVisible();
  },
};
