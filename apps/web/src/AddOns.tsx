// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { Loading } from '@oxidal/design-system/components/states';
import {
  SetupEffects,
  StemSplittingSetup,
} from '@oxidal/design-system/patterns/add-ons';
import { SettingNotice } from '@oxidal/design-system/patterns/settings-page';

import {
  installSplitterModel,
  removeSplitterModel,
  type SplitterSetup,
  splitterSetup,
} from './api';
import { EffectPacks } from './EffectPacks';
import { friendlyError } from './lib/friendlyError';

/** Download, cancel or remove the models that stem splitting needs. */
function StemSplitting({
  connected,
  onInstalled,
}: {
  connected: boolean;
  onInstalled?: () => void;
}) {
  const [state, setState] = useState<SplitterSetup | null>(null);
  const [error, setError] = useState('');
  const downloading = Boolean(state?.download);

  async function update(work: Promise<SplitterSetup>) {
    try {
      setState(await work);
      setError('');
    } catch (cause) {
      setError(friendlyError(cause, 'set up stem splitting'));
    }
  }

  useEffect(() => {
    if (!connected) return;
    let active = true;
    const read = () =>
      void splitterSetup()
        .then((next) => {
          if (active) setState(next);
        })
        .catch((cause: unknown) => {
          if (active) setError(friendlyError(cause, 'set up stem splitting'));
        });
    read();
    const timer = downloading ? window.setInterval(read, 1000) : undefined;
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [connected, downloading]);

  const some = state?.models.some((model) => model.installed) ?? false;
  useEffect(() => {
    if (some) onInstalled?.();
  }, [some, onInstalled]);

  if (!state)
    return error ? (
      <SettingNotice tone="error">{error}</SettingNotice>
    ) : (
      <Loading label="Checking stem splitting…" />
    );
  return (
    <StemSplittingSetup
      programInstalled={state.programInstalled}
      models={state.models}
      download={
        state.download
          ? {
              mode: state.download.mode,
              done: state.download.doneBytes,
              total: state.download.totalBytes,
            }
          : undefined
      }
      error={error || state.error || undefined}
      disabled={!connected}
      onInstall={(mode) => void update(installSplitterModel(mode))}
      onRemove={(mode) => void update(removeSplitterModel(mode))}
    />
  );
}

/** Both downloads are opt-in, and neither depends on the other. */
export function AddOns({
  connected,
  audioRunning,
  onInstalled,
  setup = false,
}: {
  connected: boolean;
  audioRunning: boolean;
  onInstalled?: () => void;
  setup?: boolean;
}) {
  const choices = (
    <>
      <StemSplitting connected={connected} onInstalled={onInstalled} />
      <EffectPacks
        connected={connected}
        audioRunning={audioRunning}
        onInstalled={onInstalled}
      />
    </>
  );
  return setup ? <SetupEffects>{choices}</SetupEffects> : choices;
}
