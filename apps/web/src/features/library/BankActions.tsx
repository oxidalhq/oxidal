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
import { clearBankRun, startBankRun, useBankRun } from './bankRun';

/** The reviewed plan with the rig's settings as they are now. */
async function sameSelection(plan: BankPreview): Promise<BankPreview> {
  const { audio, entries } = await reviewPreparation();
  if (
    audio.session !== plan.audio.session ||
    audio.configured?.revision !== plan.audio.configured?.revision ||
    JSON.stringify(entries) !== JSON.stringify(plan.entries)
  )
    throw new Error(
      'The bank or rig changed while levels were measured. Review the current selection and try again.',
    );
  return { ...plan, audio };
}

/** Both Mine and Gapless Bank use the same measured restart and stale checks. */
export function BankActions({
  members,
  playing,
  preview,
  whole,
  onWhole,
  nameOf,
  canPrepare,
  disabled,
  onRefresh,
}: {
  members: string[];
  playing: string | null | undefined;
  preview?: BankPreview;
  /** Load the whole bank. Left out where the plan cannot be changed. */
  whole?: boolean;
  onWhole?: (enabled: boolean) => void;
  nameOf: (id: string) => string;
  canPrepare: boolean;
  disabled: boolean;
  onRefresh: () => void;
}) {
  const { busy, status, error, finished, loadNow } = useBankRun();
  const seen = useRef(finished);
  useEffect(() => {
    if (seen.current === finished) return;
    seen.current = finished;
    onRefresh();
  }, [finished, onRefresh]);
  useEffect(() => clearBankRun, []);
  // Mine has no plan of its own: ask what a restart would load, for the dialog.
  const [suggested, setSuggested] = useState<BankPreview>();
  const ask = !preview && canPrepare && !busy;
  const order = members.join();
  useEffect(() => {
    if (!ask) return;
    let active = true;
    reviewPreparation().then(
      (plan) => active && setSuggested(plan),
      () => active && setSuggested(undefined),
    );
    return () => {
      active = false;
    };
  }, [ask, order, playing]);
  const plan = preview ?? suggested;
  async function run(action: 'prepare' | 'matchAndPrepare' | 'levels') {
    if (disabled || busy) return;
    // The requests take a signal, but nothing on this page may cancel them.
    const { signal } = new AbortController();
    await startBankRun(
      async (report, offer) => {
        let plan =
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
          // Levels come first: new ones change the loudness of the playing
          // rig, which would be heard if the bank were loaded already.
          const skip = new AbortController();
          if (plan) offer(() => skip.abort());
          await matchBankLevels(
            entries.filter((e) => !included || included.has(e.revision)),
            nameOf,
            report,
            signal,
            skip.signal,
          );
          offer(undefined);
          // Playing on, or the new levels themselves, moved the live settings
          // in the meantime. The rig and the bank must still be the same.
          if (plan) plan = await sameSelection(plan);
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
        plan &&
        [...plan.planned, ...(plan.library ? [plan.library] : [])].map(nameOf)
      }
      loads={
        plan && {
          count: members.filter(
            (id) => id === playing || plan.planned.includes(id),
          ).length,
          total: members.length,
        }
      }
      whole={whole}
      onWhole={onWhole}
      status={status}
      onLoadNow={loadNow}
      error={error}
      onConfirm={(action) => void run(action)}
    />
  );
}
