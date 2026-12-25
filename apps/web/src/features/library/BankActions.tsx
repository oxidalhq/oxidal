// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { BankPreparation } from '@oxidal/design-system/patterns/bank-preparation';

import { friendlyError } from '../../lib/friendlyError';
import {
  type BankPreview,
  prepareKeepReady,
  readBank,
  reviewPreparation,
} from '../../presetChoices';
import { matchBankLevels } from './bankCalibration';

/** Both Mine and Gapless Bank use the same measured restart and stale checks. */
export function BankActions({
  members,
  playing,
  preview,
  nameOf,
  canPrepare,
  disabled,
  onBusy,
  onRefresh,
}: {
  members: string[];
  playing: string | null | undefined;
  preview?: BankPreview;
  nameOf: (id: string) => string;
  canPrepare: boolean;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onRefresh: () => void;
}) {
  const active = useRef<AbortController | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  useEffect(() => () => active.current?.abort(), []);
  async function run(action: 'prepare' | 'matchAndPrepare' | 'levels') {
    if (disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    onBusy(true);
    setStatus('');
    setError('');
    try {
      const plan =
        action === 'levels' ? null : await reviewPreparation(preview);
      const entries = plan?.entries ?? (await readBank());
      if (
        JSON.stringify(entries.map((e) => e.revision)) !==
          JSON.stringify(members) ||
        (plan && plan.audio.configured?.revision !== playing)
      )
        throw new Error(
          'The bank or rig changed. Review the current selection and try again.',
        );
      if (action !== 'prepare') {
        const included = plan ? new Set([...plan.planned, playing]) : null;
        await matchBankLevels(
          entries.filter((e) => !included || included.has(e.revision)),
          nameOf,
          setStatus,
          signal,
        );
      }
      signal.throwIfAborted();
      if (plan) {
        setStatus('Preparing rigs and restarting audio…');
        await prepareKeepReady(plan, signal);
      }
      if (!signal.aborted)
        setStatus(plan ? '' : 'Bank levels checked. Audio was not restarted.');
    } catch (cause) {
      if (!signal.aborted) {
        setStatus('');
        setError(
          friendlyError(
            cause,
            action === 'levels' ? 'even out this bank' : 'prepare Gapless Bank',
          ),
        );
      }
    } finally {
      active.current = null;
      onBusy(false);
      if (!signal.aborted) onRefresh();
    }
  }
  if (!members.length) return null;
  return (
    <BankPreparation
      disabled={disabled}
      canPrepare={canPrepare}
      planned={
        preview &&
        [...preview.planned, ...(preview.library ? [preview.library] : [])].map(
          nameOf,
        )
      }
      status={status}
      error={error}
      onConfirm={(action) => void run(action)}
    />
  );
}
