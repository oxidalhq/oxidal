// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef } from 'react';

import { BankPreparation } from '@oxidal/design-system/patterns/bank-preparation';

import { friendlyError } from '../../lib/friendlyError';
import {
  type BankPreview,
  prepareKeepReady,
  readBank,
  reviewPreparation,
} from '../../presetChoices';
import { matchBankLevels } from './bankCalibration';
import { clearBankRun, startBankRun, useBankRun } from './bankRun';

/** Both Mine and Gapless Bank use the same measured restart and stale checks. */
export function BankActions({
  members,
  playing,
  preview,
  nameOf,
  canPrepare,
  disabled,
  onRefresh,
}: {
  members: string[];
  playing: string | null | undefined;
  preview?: BankPreview;
  nameOf: (id: string) => string;
  canPrepare: boolean;
  disabled: boolean;
  onRefresh: () => void;
}) {
  const { busy, status, error, finished } = useBankRun();
  const seen = useRef(finished);
  useEffect(() => {
    if (seen.current === finished) return;
    seen.current = finished;
    onRefresh();
  }, [finished, onRefresh]);
  useEffect(() => clearBankRun, []);
  async function run(action: 'prepare' | 'matchAndPrepare' | 'levels') {
    if (disabled || busy) return;
    // The requests take a signal, but nothing on this page may cancel them.
    const { signal } = new AbortController();
    await startBankRun(
      async (report) => {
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
            report,
            signal,
          );
        }
        if (!plan) return 'Bank levels checked. Audio was not restarted.';
        report('Preparing rigs and restarting audio…');
        await prepareKeepReady(plan, signal);
        return '';
      },
      (cause) =>
        friendlyError(
          cause,
          action === 'levels' ? 'even out this bank' : 'prepare Gapless Bank',
        ),
    );
  }
  if (!members.length) return null;
  return (
    <BankPreparation
      disabled={disabled || busy}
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
