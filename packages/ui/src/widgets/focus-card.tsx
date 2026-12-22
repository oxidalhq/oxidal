// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { PushPin } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import type { BlockReading } from '../lib/block-readings';
import { BlockReadings } from './block-readings';
import { UnsavedBlock } from './unsaved-block';

/** Shared contents for Focus signal-path cards. @see docs/interface.md */
export function FocusCard({
  name,
  category,
  enabled,
  icon,
  cover,
  summary,
  readings,
  maker,
  pin,
  unsaved,
  linked,
  preview,
}: {
  name: string;
  category?: string;
  enabled: boolean;
  icon: ReactNode;
  cover?: ReactNode;
  summary?: ReactNode;
  readings?: BlockReading[];
  maker?: string;
  pin: number;
  unsaved?: boolean;
  linked?: boolean;
  preview?: boolean;
}) {
  const badge = pin >= 0 && (
    <span
      className={
        cover
          ? 'absolute top-2 right-2 inline-flex items-center gap-1 text-xs'
          : 'mr-2 ml-auto inline-flex items-center gap-1'
      }
      aria-label={'Pinned ' + (pin + 1)}
    >
      <PushPin weight="fill" />
      {pin + 1}
    </span>
  );
  return (
    <>
      {unsaved && <UnsavedBlock />}
      {cover ? (
        <>
          {badge}
          {cover}
        </>
      ) : (
        <>
          <span
            className="flex w-full items-center justify-between"
            data-preview={preview || undefined}
            data-linked={!!linked}
            data-bypassed={!enabled}
          >
            <span className="focus-symbol" aria-hidden="true">
              {icon}
            </span>
            {badge}
            <small className="truncate font-mono uppercase">
              {enabled ? category : 'Bypass'}
            </small>
          </span>{' '}
          <span className="rf-identity">
            <strong>{name}</strong>
            {maker && <span className="rf-maker">{maker}</span>}
          </span>{' '}
          <span aria-hidden="true" className="rf-block-summary">
            {readings?.length ? <BlockReadings readings={readings} /> : summary}
          </span>
        </>
      )}
    </>
  );
}
