// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { Caption } from '../components/ui/text';

type Page = {
  title: string;
  slots: {
    name: string;
    opening: string;
    quality?: string;
    down: boolean;
    revision?: string;
    entry?: string;
    ambiguous: boolean;
  }[];
};

/** Preview only. Preparation and controller assignment are separate actions. */
export function StageBank({
  read,
  add,
  disabled,
}: {
  read: () => Promise<Page[]>;
  add: (revisions: string[]) => Promise<boolean>;
  disabled: boolean;
}) {
  const [pages, setPages] = useState<Page[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const first = useRef(read);
  useEffect(() => {
    let active = true;
    first
      .current()
      .then((found) => active && setPages(found))
      .catch(() => active && setError(true))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);
  async function refresh() {
    setLoading(true);
    setError(false);
    try {
      setPages(await read());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  const pending = (group: Page[]) =>
    group.flatMap((p) =>
      p.slots.flatMap((s) =>
        s.revision && !s.entry && !s.ambiguous ? [s.revision] : [],
      ),
    );
  const core = pending(pages.slice(0, 3));
  const all = pending(pages);
  async function append(ids: string[]) {
    if (await add(ids)) await refresh();
  }
  return (
    <>
      <Caption>
        32 ready-made presets on eight pages, laid out for a four-switch pedal
        such as the Chocolate. Add a page, or all of them, to this bank.
      </Caption>
      <Caption>
        They use Oxidal pedals, but you still need the amp and cabinet files. On
        a Pi 5 with Full captures, start at 48 kHz and 128 frames. Adding
        presets leaves the sound playing and your pedal’s assignments alone.
      </Caption>
      {loading ? (
        <Caption role="status">Checking saved versions…</Caption>
      ) : error ? (
        <div role="alert">
          Could not read saved versions.{' '}
          <Button size="sm" onClick={() => void refresh()}>
            Retry
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={disabled || !core.length}
              onClick={() => void append(core)}
            >
              Add from pages 1–3 ({core.length})
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={disabled || !all.length}
              onClick={() => void append(all)}
            >
              Add all saved ({all.length})
            </Button>
          </div>
          <div className="grid gap-3 @2xl:grid-cols-2">
            {pages.map((page, i) => {
              const ids = pending([page]);
              return (
                <section
                  className="grid min-w-0 gap-1 border-t border-border pt-2"
                  key={page.title}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <strong className="text-sm">
                      {i + 1} · {page.title}
                    </strong>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={disabled || !ids.length}
                      onClick={() => void append(ids)}
                    >
                      Add page {i + 1} ({ids.length})
                    </Button>
                  </div>
                  {page.slots.map((slot, j) => (
                    <div
                      key={slot.name}
                      className="flex items-baseline gap-2 text-sm"
                    >
                      <b>{'ABCD'[j]}</b>
                      <div className="min-w-0 flex-1">
                        {slot.name}
                        <Caption>
                          {slot.opening}
                          {slot.down ? ' · Down 1 semitone' : ''}
                          {slot.quality && ' · Saved ' + slot.quality}
                        </Caption>
                      </div>
                      <Caption>
                        {slot.ambiguous
                          ? 'Check versions'
                          : slot.entry
                            ? 'In bank'
                            : slot.revision
                              ? 'Saved'
                              : 'Needs setup'}
                      </Caption>
                    </div>
                  ))}
                </section>
              );
            })}
          </div>
          <Caption>
            In Settings → MIDI → Gapless Bank programs, choose Chocolate 1 and
            preview Stage 32. Only Playing and Ready rigs can switch during a
            song.
          </Caption>
        </>
      )}
    </>
  );
}
