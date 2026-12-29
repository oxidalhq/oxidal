// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { Loading } from '@oxidal/design-system/components/states';
import { Caption } from '@oxidal/design-system/components/text';
import { RecommendedPacks } from '@oxidal/design-system/patterns/add-ons';
import { PluginPacks } from '@oxidal/design-system/patterns/engine-settings';
import { SettingNotice } from '@oxidal/design-system/patterns/settings-page';

import {
  changeEffectPack,
  type EffectPacks as EffectPacksState,
  effectPacks,
  graphLibrary,
  rigLibrary,
} from './api';
import { RecoveryAction } from './FailureNotice';
import { type PresetPlugins, presetsUsingPack } from './lib/effectPackUsage';
import { friendlyError } from './lib/friendlyError';
import {
  packsPerSound,
  readySounds,
  RECOMMENDED_PACKS,
} from './lib/recommendedPacks';
import { useFailure } from './lib/useFailure';

/** Curated packs only: package names and qualification counts come from the device. */
export function EffectPacks({
  connected,
  audioRunning,
  onInstalled,
}: {
  connected: boolean;
  audioRunning: boolean;
  /** Setup shows its step as done once something is installed. */
  onInstalled?: () => void;
}) {
  const { failure: recoverFailure, fail: recoverFail } = useFailure();
  const [state, setState] = useState<EffectPacksState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  // Saved presets and the LV2 effects they need, to protect removal (7.17).
  const [presets, setPresets] = useState<PresetPlugins[] | null>(null);

  useEffect(() => {
    let active = true;
    async function read() {
      const found: PresetPlugins[] = [];
      let after: string | undefined;
      for (let page = 0; page < 100; page += 1) {
        const next = await rigLibrary(after);
        found.push(
          ...next.presets.map((p) => ({
            name: p.name,
            plugins: p.lv2_plugins ?? [],
          })),
        );
        if (!next.next) break;
        after = next.next;
      }
      // Older effects-only presets keep their plugin URIs in bindings.
      for (const graph of await graphLibrary().catch(() => [])) {
        found.push({
          name: graph.preset.name,
          plugins: graph.preset.bindings.map((b) => b.uri),
        });
      }
      return found;
    }
    if (connected)
      void read()
        .then((found) => {
          if (active) setPresets(found);
        })
        .catch(() => {
          if (active) setPresets(null);
        });
    return () => {
      active = false;
    };
  }, [connected]);

  useEffect(() => {
    let active = true;
    if (connected)
      void effectPacks()
        .then((next) => {
          if (active) {
            setState(next);
            setError('');
          }
        })
        .catch((cause: unknown) => {
          if (active) setError(friendlyError(cause, 'change effect packs'));
        });
    return () => {
      active = false;
    };
    // Read again when audio starts or stops: the device's own audio flag
    // decides whether Install and Remove are offered.
  }, [connected, audioRunning]);

  const some = state?.packs.some((pack) => pack.installed) ?? false;
  useEffect(() => {
    if (some) onInstalled?.();
  }, [some, onInstalled]);

  useEffect(() => {
    if (!connected || !state?.job) return;
    let active = true;
    const timer = window.setInterval(() => {
      void effectPacks()
        .then((next) => {
          if (active) {
            setState(next);
            setError('');
          }
        })
        .catch((cause: unknown) => {
          if (active) setError(friendlyError(cause, 'change effect packs'));
        });
    }, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [connected, state?.job]);

  async function change(id: string, action: 'install' | 'remove') {
    setBusy(id);
    setError('');
    try {
      setState(await changeEffectPack(id, action));
    } catch (cause) {
      setError(friendlyError(cause, 'change effect packs'));
      recoverFail(cause, 'change effect packs', () => void change(id, action));
    } finally {
      setBusy(null);
    }
  }

  // The device installs one pack at a time, so this page asks for each in turn.
  const [installingAll, setInstallingAll] = useState(false);
  const [needed, setNeeded] = useState<string[][] | null>(null);
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    void packsPerSound()
      .then((packs) => {
        if (open.current) setNeeded(packs);
      })
      .catch(() => undefined);
    return () => {
      open.current = false;
    };
  }, []);
  async function installAll(ids: string[]) {
    setInstallingAll(true);
    setError('');
    try {
      for (const id of ids) {
        let next = await changeEffectPack(id, 'install');
        while (next.job && open.current) {
          setState(next);
          await new Promise((done) => window.setTimeout(done, 1000));
          next = await effectPacks();
        }
        if (!open.current) return;
        setState(next);
        // The device's own message says why a pack was not installed.
        if (!next.packs.find((pack) => pack.id === id)?.installed) break;
      }
    } catch (cause) {
      if (open.current) setError(friendlyError(cause, 'change effect packs'));
    } finally {
      if (open.current) setInstallingAll(false);
    }
  }
  const installed = new Set(
    state?.packs.filter((pack) => pack.installed).map((pack) => pack.id),
  );
  const missing =
    state?.packs.filter(
      (pack) =>
        !pack.installed &&
        (RECOMMENDED_PACKS as readonly string[]).includes(pack.id),
    ) ?? [];

  const playing = audioRunning || Boolean(state?.audio_running);
  return (
    <section aria-label="Effects" className="grid min-w-0">
      <h2 className="sr-only">Effects</h2>
      <Caption className="mb-2 text-xs">
        Optional LV2 packs from{' '}
        <a
          href="https://packages.debian.org/"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          Debian
        </a>
        . Each pack links to its developer. Install only the effects you want.
      </Caption>

      {state && !state.storage_writable && (
        <SettingNotice tone="warning">
          Unlock system storage and restart before changing effect packs.
        </SettingNotice>
      )}
      {error && <SettingNotice tone="error">{error}</SettingNotice>}
      {error && <RecoveryAction failure={recoverFailure} />}
      {state?.message && !state.job && (
        <SettingNotice>{state.message}</SettingNotice>
      )}

      {!state && !error && <Loading label="Reading installed effects…" />}
      {state && !state.available && (
        <SettingNotice>
          This device cannot install packages, so effect packs are shown for
          reference only.
        </SettingNotice>
      )}
      {state && needed && (
        <RecommendedPacks
          names={missing.map((pack) => pack.name)}
          ready={readySounds(needed, installed)}
          readyAfter={readySounds(
            needed,
            new Set([...installed, ...RECOMMENDED_PACKS]),
          )}
          total={needed.length}
          installing={installingAll}
          disabled={
            !connected ||
            !state.available ||
            !state.storage_writable ||
            playing ||
            busy !== null ||
            Boolean(state.job)
          }
          onInstall={() => void installAll(missing.map((pack) => pack.id))}
        />
      )}
      {state && (
        <PluginPacks
          playing={playing}
          disabled={
            !connected ||
            !state.available ||
            !state.storage_writable ||
            busy !== null ||
            installingAll
          }
          job={
            state.job
              ? { id: state.job.pack, action: state.job.action }
              : undefined
          }
          packs={state.packs.map((pack) => ({
            id: pack.id,
            name: pack.name,
            installed: pack.installed,
            effects: pack.usable_plugins,
            sizeMib: pack.size_mib,
            qualification: pack.qualification,
            website: pack.website,
            version: pack.version,
            package: pack.package,
            licenceUrl: pack.copyright_available
              ? `/api/v1/packs/${encodeURIComponent(pack.id)}/copyright`
              : undefined,
            usedBy: presets ? presetsUsingPack(pack.id, presets) : null,
          }))}
          onInstall={(pack) => void change(pack.id, 'install')}
          onRemove={(pack) => void change(pack.id, 'remove')}
        />
      )}
    </section>
  );
}
