import { useEffect, useRef, useState } from 'react';

import {
  GaplessBank,
  type GaplessEntry,
} from '@oxidal/design-system/patterns/gapless-bank';

import {
  type MidiMap,
  midiMap,
  type RigAudioState,
  rigAudioState,
} from '../../api';
import {
  allRigs,
  type BankEntry,
  readBank,
  recallBankEntry,
} from '../../presetChoices';
import { bankController } from './bankController';

/** Library order and membership are separate from live worker confirmation.
 * @see docs/library.md#gapless-preset-switching
 */
export function LiveBank({
  state,
  disabled,
  onRefresh,
  perform,
}: {
  state: RigAudioState;
  disabled: boolean;
  onRefresh: (next: RigAudioState) => void;
  perform: boolean;
}) {
  const [entries, setEntries] = useState<BankEntry[]>([]);
  const [profiles, setProfiles] = useState<MidiMap['bank_profiles']>();
  const [names, setNames] = useState(new Map<string, string>());
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const switching = useRef(false);
  const preference = perform
    ? 'oxidal.perform.bank.collapsed'
    : 'oxidal.edit.bank.collapsed';
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return (localStorage.getItem(preference) ?? String(!perform)) === 'true';
    } catch {
      return !perform;
    }
  });
  const playing = state.configured?.revision;
  useEffect(() => {
    let active = true;
    let request = 0;
    async function load() {
      const current = ++request;
      try {
        const bank = await readBank();
        if (!active || current !== request) return;
        if (!bank.length) {
          setEntries([]);
          return;
        }
        const [mapping, library] = await Promise.all([
          midiMap().catch(() => null),
          allRigs().catch(() => null),
        ]);
        if (!active || current !== request) return;
        setEntries(bank);
        setProfiles(mapping?.bank_profiles);
        if (library)
          setNames(new Map(library.presets.map((p) => [p.revision, p.name])));
      } catch {
        // The device's prepared list is authoritative even if names cannot be read.
      }
    }
    function refresh() {
      void load();
    }
    refresh();
    window.addEventListener('oxidal-bank-change', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('oxidal-bank-change', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [state.session]);
  if (!entries.length || state.phase !== 'running') return null;
  const controller = bankController(profiles, state.control);
  const loaded = new Map(state.control?.prepared?.map((p) => [p.revision, p]));
  const rows = entries.map((entry): GaplessEntry => {
    const target = loaded.get(entry.revision);
    const current = entry.revision === playing;
    return {
      id: entry.id,
      binding: controller?.binding(entry.id),
      // A renamed copy retains the source manifest's name in the worker.
      // Use the same saved identity whether the rig is playing or standing by.
      name: names.get(entry.revision) ?? entry.revision.slice(0, 8),
      state: current
        ? 'playing'
        : target?.error
          ? 'failed'
          : target
            ? 'ready'
            : 'waiting',
      reason: target?.error ?? (target?.tail ? 'Tail' : undefined),
    };
  });
  async function recall(id: string) {
    const entry = entries.find((e) => e.id === id);
    if (!entry || switching.current || disabled) return;
    switching.current = true;
    setPending(true);
    setError('');
    try {
      await recallBankEntry(entry, playing);
      onRefresh(await rigAudioState());
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not confirm the playing rig.',
      );
    } finally {
      switching.current = false;
      setPending(false);
    }
  }
  return (
    <div className="min-w-0">
      <GaplessBank
        entries={rows}
        controller={
          perform && controller
            ? {
                label: `Chocolate 1 · ${controller.page}`,
                scenes:
                  controller.page === '02 · Rigs' ? [] : controller.scenes,
              }
            : undefined
        }
        onRecall={(id) => void recall(id)}
        disabled={pending || disabled}
        collapsed={collapsed}
        onCollapsedChange={(next) => {
          setCollapsed(next);
          try {
            localStorage.setItem(preference, String(next));
          } catch {
            /* Optional preference. */
          }
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
