// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import type { ModelChoice } from '../patterns/swap-sheet';
import { SourcePicture } from '../widgets/block-source';
import { ToneMark } from './tone-source';
export function CaptureChoice({
  model: m,
  add,
  installed,
  download,
  action = 'Add',
}: {
  model: ModelChoice;
  add: (variant: number) => void;
  installed: boolean;
  download: () => void;
  action?: 'Add' | 'Use';
}) {
  const [failed, fail] = useState(false);
  const [variant, setVariant] = useState(0);
  const tone = m.origin;
  if (tone?.kind !== 'tone3000') return null;
  const ready = installed || m.downloaded;
  return (
    <article className="grid gap-2 border-b py-3">
      <div className="flex items-center gap-3">
        <SourcePicture source={tone} className="size-16" />
        <div className="min-w-0">
          <ToneMark tone={tone} />
          <h3 className="font-semibold">{m.label}</h3>
          <p className="text-xs">
            {tone.creator.name} · {tone.gear} · {tone.format}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        {m.variants?.length ? (
          <select
            className="min-h-touch rounded-md border bg-background px-2"
            aria-label={'Model for ' + m.label}
            value={variant}
            onChange={(e) => setVariant(Number(e.target.value))}
          >
            {m.variants.map((v, i) => (
              <option key={v.id} value={i}>
                {v.label}
              </option>
            ))}
          </select>
        ) : (
          m.caption
        )}
        {ready ? (
          <Button
            aria-label={action + ' ' + m.label}
            onClick={() => add(variant + 1)}
          >
            {action}
          </Button>
        ) : (
          <Button
            variant="outline"
            aria-label={(failed ? 'Retry ' : 'Download ') + m.label}
            onClick={() => {
              if (!failed && m.id === 't3k-5150') {
                fail(true);
                return;
              }
              download();
            }}
          >
            {failed ? 'Retry' : 'Download'}
          </Button>
        )}
      </div>
      <small role="status">
        {ready
          ? 'On device'
          : failed
            ? 'Download failed · Rig unchanged'
            : 'Sample download'}{' '}
        · {tone.licence}
      </small>
    </article>
  );
}
