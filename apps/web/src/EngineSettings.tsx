// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { Caption } from '@oxidal/design-system/components/text';
import {
  type CaptureEngineInfo,
  CaptureEngineRow,
} from '@oxidal/design-system/patterns/engine-settings';
import {
  SettingGroup,
  SettingNotice,
  SettingRow,
} from '@oxidal/design-system/patterns/settings-page';

import {
  type AudioState,
  captureEngine,
  graphAudioState,
  type NativeDefaults,
  nativeDefaults,
  playbackCommand,
  playbackState,
  rigAudioState,
} from './api';
import { formatDefault, settingHelp } from './engineHelp';
import { friendlyError } from './lib/friendlyError';
import { SettingDialog } from './SettingDialog';

/**
 * The running native engine's unit-wide settings. They are kept across presets
 * and not saved in them, so they live in Settings rather than in Rig.
 * @see docs/native-tone3000.md
 */
export function EngineSettings({ connected }: { connected: boolean }) {
  const [state, setState] = useState<AudioState | null>(null);
  const [defaults, setDefaults] = useState<NativeDefaults | null>(null);
  const [engine, setEngine] = useState<CaptureEngineInfo>(null);
  // Mixed and effects presets play in their own engine (7.17).
  const [other, setOther] = useState<'mixed' | 'effects' | null>(null);
  const [editing, setEditing] = useState<{
    control: AudioState['controls'][number];
    session: string;
    revision: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void playbackState()
      .then((next) => {
        if (active) setState(next);
      })
      .catch(() => {
        /* Shown as unavailable below. */
      });
    void Promise.allSettled([rigAudioState(), graphAudioState()]).then(
      ([rig, graph]) => {
        if (!active) return;
        if (rig.status === 'fulfilled' && rig.value?.phase === 'running')
          setOther(rig.value.control?.authoring?.length ? 'mixed' : 'effects');
        else if (
          graph.status === 'fulfilled' &&
          graph.value?.phase === 'running'
        )
          setOther('effects');
      },
    );
    void captureEngine()
      .then((report) => {
        if (active)
          setEngine({
            fast: report.a2_engine === 'nam-a2-engine',
            comparison: report.comparison,
            release: report.tone3000,
          });
      })
      .catch(() => {
        /* Shown as Unknown. */
      });
    void nativeDefaults()
      .then((next) => {
        if (active) setDefaults(next);
      })
      .catch(() => {
        /* Defaults are optional context. */
      });
    return () => {
      active = false;
    };
  }, []);
  const settings =
    state?.phase === 'running'
      ? (state.authoring?.settings ?? []).filter(
          (setting) => !setting.target.startsWith('block:'),
        )
      : [];
  return (
    <SettingGroup title="Running engine">
      <CaptureEngineRow engine={engine} />
      {settings.length ? (
        <>
          <Caption className="mb-1 text-xs">
            This unit · kept across presets, not saved in them. Applying a
            change restarts audio briefly. Device defaults below are what a
            fresh start uses.
          </Caption>
          <div role="group" aria-label="Prepared DSP settings">
            {settings.map((setting) => {
              const raw = defaults?.settings.parameters[setting.target];
              const shown =
                raw != null && Math.abs(raw - setting.value) > 1e-4
                  ? formatDefault(setting.target, raw)
                  : null;
              return (
                <SettingRow
                  key={setting.target}
                  label={setting.label}
                  caption={
                    <>
                      {settingHelp[setting.target] ?? 'Engine setting.'}
                      {shown && ` Device default: ${shown}.`}
                    </>
                  }
                >
                  <span className="font-mono text-sm tabular-nums">
                    {formatDefault(setting.target, setting.value) ??
                      setting.display}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`${setting.label} · ${setting.display}`}
                    disabled={!connected || busy}
                    onClick={() =>
                      state &&
                      setEditing({
                        control: setting,
                        session: state.session,
                        revision: state.revision,
                      })
                    }
                  >
                    Change…
                  </Button>
                </SettingRow>
              );
            })}
          </div>
        </>
      ) : other ? (
        <SettingNotice>
          {other === 'mixed'
            ? 'A mixed preset with TONE3000 blocks is playing. Its NAM blocks use the settings saved in the preset; change them on each block in Rig.'
            : 'An effects preset is playing. It has no TONE3000 blocks, so there is no engine setting to change.'}{' '}
          The device defaults below apply at the next audio start.
        </SettingNotice>
      ) : (
        <SettingNotice>
          Audio is stopped. Play a TONE3000 preset to change the running engine;
          the device defaults below apply whenever audio starts.
        </SettingNotice>
      )}
      {error && <SettingNotice tone="error">{error}</SettingNotice>}
      {editing && state && (
        <SettingDialog
          control={editing.control}
          detail={settingHelp[editing.control.target]}
          step={state.authoring?.setting_steps?.[editing.control.target]}
          busy={busy}
          stale={
            state.session !== editing.session ||
            state.revision !== editing.revision
          }
          onCancel={() => setEditing(null)}
          onApply={async (value) => {
            setBusy(true);
            setError('');
            try {
              setState(
                await playbackCommand(state, {
                  kind: 'authoring',
                  action: {
                    kind: 'parameter',
                    parameter: editing.control.target,
                    value,
                  },
                }),
              );
              setEditing(null);
            } catch (cause) {
              setError(friendlyError(cause, 'change TONE3000 engine settings'));
              try {
                setState(await playbackState());
              } catch {
                /* Keep the last confirmed state. */
              }
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
    </SettingGroup>
  );
}
