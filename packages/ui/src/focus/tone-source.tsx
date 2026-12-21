// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import { safeLink } from '../lib/links';
import { modelCount } from '../lib/model-count';
import { ExpandablePicture, ProviderMark } from '../widgets/block-source';
import type { Tone } from './rig-model';

export function ToneMark({ tone }: { tone: Tone }) {
  return (
    <span className="rf-tone-mark">
      <ProviderMark source={tone} />
    </span>
  );
}

export function CaptureInfo({
  tone,
  compact = false,
}: {
  tone: Tone;
  compact?: boolean;
}) {
  const profile = safeLink(tone.creator.profile);
  const page = safeLink(tone.page);
  const by = tone.creator.username
    ? '@' + tone.creator.username
    : tone.creator.name;
  return (
    <div className="rf-capture">
      <ExpandablePicture
        key={tone.title}
        source={tone}
        className={compact ? 'size-28 rounded-xl' : 'size-32 rounded-xl'}
      />
      <div className="min-w-0">
        {!compact && <strong className="block">{tone.title}</strong>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {profile ? (
            <a
              href={profile}
              title={tone.creator.name}
              target="_blank"
              rel="noopener noreferrer"
            >
              {by}
            </a>
          ) : (
            <span>{by}</span>
          )}
          {page && (
            <a href={page} target="_blank" rel="noopener noreferrer">
              View {tone.format === 'IR' ? 'IR' : 'capture'} ↗
            </a>
          )}
        </div>
        <p className="text-muted-foreground">
          {[
            tone.gear,
            tone.format,
            modelCount(tone.models, tone.onDevice),
            tone.licence,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {!compact && tone.creator.username && <p>{tone.creator.name}</p>}
      </div>
    </div>
  );
}
export function ToneDetails({
  tone,
  value,
  locked = false,
  onSelect,
}: {
  tone: Tone;
  value?: number;
  locked?: boolean;
  onSelect: (i: number) => void;
}) {
  return (
    <div className="grid gap-3 py-3">
      <ToneMark tone={tone} />
      <CaptureInfo tone={tone} />
      {tone.counts && (
        <p className="text-xs">
          {[
            tone.counts.a2 && tone.counts.a2 + ' A2',
            tone.counts.standard && tone.counts.standard + ' standard',
            tone.counts.custom && tone.counts.custom + ' custom',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <div role="group" aria-label="Models" className="grid grid-cols-2 gap-2">
        {Array.from({ length: tone.models ?? 1 }, (_, i) => (
          <Button
            key={i}
            variant={value === i + 1 ? 'default' : 'outline'}
            disabled={locked}
            aria-pressed={value === i + 1}
            onClick={() => onSelect(i + 1)}
          >
            Model {i + 1}
          </Button>
        ))}
      </div>
      <small>Sample data · No audio</small>
    </div>
  );
}

// Storybook stays local. Hosted Select and credentials belong to the app.
export function TonePreview({
  tone,
  load,
  children,
}: {
  children?: React.ReactNode;
  tone: Tone;
  load: (model: number) => void;
}) {
  const [preview, setPreview] = useState(false);
  return (
    <div className="mt-3 grid gap-2 border-t pt-3">
      {preview ? (
        <>
          {' '}
          <ToneDetails tone={tone} onSelect={load} />
          {children}
        </>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <img
              alt="Oxidal"
              className="h-4 w-auto dark:invert"
              src="/brand/wordmark.svg"
            />{' '}
            × <ToneMark tone={tone} />
          </div>
          <p className="text-sm">
            Discover community NAM captures and cabinet IRs. This preview uses a
            sample without signing in.
          </p>
          <Button variant="outline" onClick={() => setPreview(true)}>
            Browse <ToneMark tone={tone} />{' '}
            <span className="text-xs">demo</span>
          </Button>
        </>
      )}
    </div>
  );
}
