// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState } from 'react';
import { expect, within } from 'storybook/test';

import { cn } from '../lib/cn';

/**
 * Oxidal side by side with TONE3000's design requirements for apps that use
 * its API. Oxidal is not a TONE3000 partner and never claims to be.
 * Each row pairs what TONE3000 asks for with the Oxidal story that answers
 * it, and says plainly where Oxidal falls short.
 * Source: https://www.tone3000.com/api#design-requirements (read 2026-12-17).
 */
const meta: Meta = {
  title: 'Compliance/TONE3000 design requirements',
  parameters: { layout: 'fullscreen' },
};
export default meta;

const SOURCE = 'https://www.tone3000.com/api#design-requirements';

type Verdict = 'Meets' | 'Partly' | 'Missing';

const REQUIREMENTS: {
  n: number;
  title: string;
  asks: string[];
  verdict: Verdict;
  oxidal: string;
  /** `fill`: a full-screen story, shown in a 16:10 frame. */
  story?: { id: string; name: string; fill?: boolean };
}[] = [
  {
    n: 1,
    title: 'Entry point',
    asks: [
      'Reach TONE3000 from the place where a tone is added to or changed in a signal block.',
    ],
    verdict: 'Meets',
    oxidal:
      'Adding or swapping a capture block opens the model browser, which searches TONE3000 beside the files on the device.',
    story: {
      id: 'patterns-model-browser--search-filter-and-try',
      name: 'Model browser · search, filter, open a tone and try it',
    },
  },
  {
    n: 2,
    title: 'Introduction before sign-in',
    asks: [
      'Before sign-in, show a screen that introduces TONE3000 and what it offers, with a Continue button.',
      'TONE3000 calls this a partnership splash and suggests copy for formal partners.',
    ],
    verdict: 'Missing',
    oxidal:
      'Oxidal is not a TONE3000 partner, so it must not use the partnership copy or claim any endorsement. An honest introduction would meet the intent: TONE3000 is a community library of NAM captures and IRs, Oxidal reads it through TONE3000’s public API, and sign-in happens on TONE3000. Today, signed out, the browser shows only “Sign in to search TONE3000” and a Sign in button, with no introduction and no full TONE3000 logo.',
    story: {
      id: 'patterns-model-browser--signed-out',
      name: 'Model browser · not signed in',
    },
  },
  {
    n: 3,
    title: 'Authentication',
    asks: [
      'After Continue, sign in through TONE3000: the user enters an email and a 6-digit code.',
      'Hardware that cannot open a browser may use TONE3000’s device authorization flow instead.',
    ],
    verdict: 'Meets',
    oxidal:
      'Oxidal is hardware, so it uses the device flow: it shows TONE3000’s sign-in code and the user enters it on TONE3000 from a phone or laptop. Oxidal never sees the email or password.',
    story: {
      id: 'patterns-tone3000--sign-in',
      name: 'TONE3000 · sign in with a code',
    },
  },
  {
    n: 4,
    title: 'Tone list views',
    asks: [
      'Each tone shows its image, gear title, gear type, format (NAM or IR) and creator (username and avatar), with TONE3000 branding on the view.',
      'Show the signed-in user’s avatar and username, and tabs for Favorites, Created and Downloaded.',
      'Always offer a clear path to the full TONE3000 catalogue through the Select flow.',
    ],
    verdict: 'Meets',
    oxidal:
      'Rows show the picture, title, gear, format and the creator’s avatar and @username. The header carries the TONE3000 logo and the signed-in profile, with Favorites, Created and Downloaded lists. “Find on TONE3000” opens TONE3000’s own page.',
    story: {
      id: 'patterns-model-browser--only-tone-3000',
      name: 'Model browser · only TONE3000',
    },
  },
  {
    n: 5,
    title: 'Loaded tones in the signal chain',
    asks: [
      'A block holding a TONE3000 tone shows the tone image and the TONE3000 mark.',
      'Where space allows, also show the title, gear type, format and creator.',
    ],
    verdict: 'Meets',
    oxidal:
      'Capture blocks on the Focus canvas show the TONE3000 mark, the title, the gear type, the format and the creator, such as “Amp · NAM A2 · @creator”. At small zoom the mark becomes hard to read.',
    story: {
      id: 'focus-experience-workspace--live-show',
      name: 'Focus · live show (Plexi 50 A is a TONE3000 tone)',
      fill: true,
    },
  },
  {
    n: 6,
    title: 'Tone details',
    asks: [
      'Opening a tone shows the pack image, title, gear type, format, creator and, where space allows, the creator’s description.',
      'A model selector lets the user switch between the models in the pack.',
    ],
    verdict: 'Meets',
    oxidal:
      'The source card shows the picture, title, gear, format, creator, the creator’s description, licence and “Powered by TONE3000”, with a link to the tone’s page. The block editor lists every model in the tone, marks the one playing and which are on the device, and gets any other model straight into the block.',
    story: {
      id: 'shared-widgets-models-in-a-tone--one-of-three',
      name: 'Models in a tone · one of three on the device',
    },
  },
  {
    n: 7,
    title: 'Logo usage',
    asks: [
      'Show the full TONE3000 logo before the short T3K mark, so users know what T3K means.',
      'Use the full logo at entry points; use the T3K mark in buttons that open the Select flow and as a marker on signal blocks.',
    ],
    verdict: 'Meets',
    oxidal:
      'Each browser session remembers when the full logo has been on screen. Until then every place shows the full logo; after that, compact places such as block markers switch to the T3K mark.',
    story: {
      id: 'focus-tones-capture-block--long-name',
      name: 'Capture block · long name',
    },
  },
];

/**
 * One story, drawn whole: the frame grows to the story's own height, so a
 * section never scrolls inside itself. A full-screen story fills a 16:10 frame.
 */
function StoryFrame({
  title,
  id,
  fill,
}: {
  title: string;
  id: string;
  fill?: boolean;
}) {
  const [height, setHeight] = useState<number>();
  const watch = useRef<ResizeObserver | null>(null);
  useEffect(() => () => watch.current?.disconnect(), []);
  const measure = (frame: HTMLIFrameElement) => {
    const doc = frame.contentDocument;
    if (!doc || fill) return;
    doc.documentElement.style.overflow = 'hidden';
    const root = doc.getElementById('storybook-root') ?? doc.body;
    // The story's padding sits around its root: count it above and below.
    const fit = () =>
      setHeight(Math.ceil(root.scrollHeight + 2 * root.offsetTop) + 2);
    watch.current?.disconnect();
    watch.current = new ResizeObserver(fit);
    watch.current.observe(root);
    fit();
  };
  return (
    <iframe
      title={title}
      src={`iframe.html?id=${id}&viewMode=story`}
      scrolling="no"
      onLoad={(e) => measure(e.currentTarget)}
      style={
        fill
          ? { aspectRatio: '16 / 10', height: 'auto' }
          : { height: height ?? 320 }
      }
      className={cn(
        'w-full overflow-hidden rounded-lg border border-border bg-background',
      )}
    />
  );
}

const VERDICT_CLASS: Record<Verdict, string> = {
  Meets: 'border-foreground bg-foreground text-background',
  Partly: 'border-foreground bg-card text-foreground',
  Missing: 'border-destructive bg-card text-destructive',
};

function Badge({ verdict }: { verdict: Verdict }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${VERDICT_CLASS[verdict]}`}
    >
      {verdict}
    </span>
  );
}

function Compliance() {
  const count = (v: Verdict) =>
    REQUIREMENTS.filter((r) => r.verdict === v).length;
  return (
    <main className="grid gap-6 bg-background p-6 text-foreground">
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold">TONE3000 design requirements</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          What TONE3000 asks of apps that use its API, beside the Oxidal design
          that answers it. Oxidal is not a TONE3000 partner: it follows these
          requirements without claiming any partnership or endorsement. Read
          from{' '}
          <a
            className="underline"
            href={SOURCE}
            target="_blank"
            rel="noreferrer"
          >
            TONE3000’s design requirements
          </a>{' '}
          on 17 December 2026; check that page again before sign-off.
        </p>
        <p className="flex flex-wrap gap-3 text-sm" aria-label="Summary">
          <span>{count('Meets')} meet</span>
          <span>{count('Partly')} partly</span>
          <span>{count('Missing')} missing</span>
        </p>
      </header>
      {REQUIREMENTS.map((r) => (
        <section
          key={r.n}
          aria-label={`${r.n}. ${r.title}`}
          className="grid gap-4 rounded-xl border border-border bg-card p-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
        >
          <div className="grid content-start gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              {r.n}. {r.title} <Badge verdict={r.verdict} />
            </h2>
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              TONE3000 asks
            </h3>
            <ul className="m-0 grid list-disc gap-1 pl-5 text-sm">
              {r.asks.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
            <h3 className="mt-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Oxidal
            </h3>
            <p className="m-0 text-sm">{r.oxidal}</p>
          </div>
          {r.story && (
            <figure className="m-0 grid gap-1">
              <StoryFrame
                title={`Oxidal: ${r.story.name}`}
                id={r.story.id}
                fill={r.story.fill}
              />
              <figcaption className="text-xs text-muted-foreground">
                {r.story.name} ·{' '}
                <a
                  className="underline"
                  href={`?path=/story/${r.story.id}`}
                  target="_top"
                >
                  open the story
                </a>
              </figcaption>
            </figure>
          )}
        </section>
      ))}
    </main>
  );
}

export const SideBySide: StoryObj = {
  name: 'Oxidal beside TONE3000',
  render: () => <Compliance />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const r of REQUIREMENTS)
      await expect(
        canvas.getByRole('region', { name: `${r.n}. ${r.title}` }),
      ).toBeVisible();
    await expect(canvas.getByText('1 missing')).toBeVisible();
    await expect(canvas.getByText('0 partly')).toBeVisible();
  },
};
