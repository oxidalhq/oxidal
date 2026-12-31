// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '@oxidal/design-system/components/sheet';
import { useMedia } from '@oxidal/design-system/lib/use-media';
import { FocusPresetList } from '@oxidal/design-system/patterns/focus-preset-list';
import {
  GaplessBank,
  type GaplessEntry,
} from '@oxidal/design-system/patterns/gapless-bank';

import {
  type MidiMap,
  midiMap,
  rigAudioCommand,
  type RigAudioState,
  rigAudioState,
  updateMidiMap,
} from '../../api';
import {
  allRigs,
  type BankEntry,
  readBank,
  recallBankEntry,
} from '../../presetChoices';
import { type GigSession, GigStage } from '../stage/GigStage';
import { lastBank, rememberBank } from './lastBank';
import { useBankControllers } from './useBankControllers';

function useBankDisclosure(preference: string, initial: boolean) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return (localStorage.getItem(preference) ?? String(initial)) === 'true';
    } catch {
      return initial;
    }
  });
  return {
    collapsed,
    onCollapsedChange(next: boolean) {
      setCollapsed(next);
      try {
        localStorage.setItem(preference, String(next));
      } catch {
        /* Optional preference. */
      }
    },
  };
}

/** Library order and membership are separate from live worker confirmation.
 * @see docs/library.md#gapless-preset-switching
 */
export function LiveBank({
  state,
  disabled,
  onRefresh,
  perform,
  gig,
}: {
  gig?: GigSession;
  state: RigAudioState;
  disabled: boolean;
  onRefresh: (next: RigAudioState) => void;
  perform: boolean;
}) {
  const [entries, setEntries] = useState<BankEntry[]>(
    () => lastBank()?.entries ?? [],
  );
  /** The first answer about the bank has arrived. */
  const [known, setKnown] = useState(() => !!lastBank());
  const [mapping, setMapping] = useState<MidiMap | undefined>(
    () => lastBank()?.mapping,
  );
  const profiles = mapping ? (mapping.bank_profiles ?? []) : undefined;
  const controllers = useBankControllers(mapping, state.control);
  const [savingMode, setSavingMode] = useState(false);
  const [names, setNames] = useState(
    () => lastBank()?.names ?? new Map<string, string>(),
  );
  const [error, setError] = useState('');
  const [picker, setPicker] = useState(false);
  const [pending, setPending] = useState(false);
  const switching = useRef(false);
  // Keep both rows of switches in reach when the phone rotates to landscape.
  const short = useMedia('(max-height: 480px)');
  const compact = useBankDisclosure(
    'oxidal.perform.bank.short.collapsed',
    true,
  );
  const standard = useBankDisclosure(
    perform ? 'oxidal.perform.bank.collapsed' : 'oxidal.edit.bank.collapsed',
    !perform,
  );
  const playing = state.configured?.revision;
  const inGig = !!gig;
  useEffect(() => {
    let active = true;
    let request = 0;
    async function load() {
      const current = ++request;
      try {
        const bank = await readBank();
        if (!active || current !== request) return;
        rememberBank({
          entries: bank,
          names: lastBank()?.names ?? new Map(),
          mapping: lastBank()?.mapping,
        });
        setKnown(true);
        setEntries(bank);
        if (!bank.length && !inGig) return;
        const [mapping, library] = await Promise.all([
          midiMap().catch(() => null),
          allRigs().catch(() => null),
        ]);
        if (!active || current !== request) return;
        setMapping(mapping ?? undefined);
        rememberBank({
          entries: bank,
          names: lastBank()?.names ?? new Map(),
          mapping: mapping ?? undefined,
        });
        if (library) {
          const names = new Map(
            library.presets.map((p) => [p.revision, p.name]),
          );
          rememberBank({
            entries: bank,
            names,
            mapping: mapping ?? undefined,
          });
          setNames(names);
        }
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
  }, [state.session, inGig]);
  async function saveMode(input: string, automatic: boolean) {
    if (!mapping || disabled || savingMode) return;
    setSavingMode(true);
    setError('');
    const { revision, bank_profiles, ...rest } = mapping;
    try {
      const saved = await updateMidiMap({
        ...rest,
        expected_revision: revision,
        bank_profiles: bank_profiles?.map((profile) =>
          profile.input !== input
            ? profile
            : {
                ...profile,
                auto_scene: automatic,
                scenes: profile.chocolate
                  ? automatic
                    ? 0
                    : 4
                  : profile.scenes,
              },
        ),
      });
      setMapping(saved);
      window.dispatchEvent(new Event('oxidal-bank-change'));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not save the controller mode.',
      );
    } finally {
      setSavingMode(false);
    }
  }
  if ((!entries.length && !perform) || state.phase !== 'running') return null;
  const midi = state.control?.midi;
  const ports = midi?.input_ports ?? [];
  const tag = (source: number, text: string) =>
    ports.length > 1 ? `${source + 1}·${text}` : text;
  const removed = controllers.flatMap((controller) =>
    controller.assignments.flatMap((id, i) =>
      id && !entries.some((entry) => entry.id === id)
        ? [tag(controller.source, controller.rigLabel(i))]
        : [],
    ),
  );
  const unmapped =
    profiles &&
    ports.flatMap((port, i) => {
      const connected =
        i === 0 ? midi?.connected : midi?.sources?.[i - 1]?.connected;
      return connected && !profiles.some((p) => p.input === port)
        ? [i + 1]
        : [];
    });
  const setup = [
    removed.length &&
      `Removed from bank · ${removed.join(', ')}. Reassign in Gapless Bank programs.`,
    unmapped?.length &&
      `No bank layout for MIDI input ${unmapped.join(', ')}. Program changes can load the Set list and clear ready rigs.`,
  ]
    .filter(Boolean)
    .join(' ');
  const loaded = new Map(state.control?.prepared?.map((p) => [p.revision, p]));
  const rows = entries.map((entry): GaplessEntry => {
    const target = loaded.get(entry.revision);
    const current = entry.revision === playing;
    return {
      id: entry.id,
      binding: controllers
        .flatMap((controller) => {
          const binding = controller.binding(entry.id);
          return binding ? [tag(controller.source, binding)] : [];
        })
        .join(' '),
      // A renamed copy retains the source manifest's name in the worker.
      // Use the same saved identity whether the rig is playing or standing by.
      name:
        names.get(entry.revision) ??
        target?.name ??
        (names.size ? 'Preset not found' : 'Reading the name…'),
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
  // A Library selection during a set can only address a confirmed resident.
  // Never fall through to a cold start if another screen changes the plan.
  const choices = perform
    ? [
        ...(playing
          ? [{ id: playing, name: names.get(playing) ?? 'Playing preset' }]
          : []),
        ...[...loaded.values()]
          .filter((p) => !p.error)
          .map((p) => ({
            id: p.revision,
            name: names.get(p.revision) ?? p.name,
          })),
      ]
    : [];
  const bankCount = rows.filter(
    (row) => row.state === 'playing' || row.state === 'ready',
  ).length;
  async function select(id: string) {
    setPicker(false);
    if (id === playing || switching.current || disabled) return;
    const bank = entries.find((entry) => entry.revision === id);
    if (bank) return recall(bank.id);
    const c = state.control;
    const target = loaded.get(id);
    if (!c || !target || target.error || !state.configured) return;
    switching.current = true;
    setPending(true);
    setError('');
    try {
      const next = await rigAudioCommand(state, {
        kind: 'switch',
        command: {
          revision: id,
          session: c.session,
          expected_revision: c.revision,
          fade_frames: Math.max(
            2,
            Math.round(state.configured.stream.input.sample_rate / 100),
          ),
        },
      });
      onRefresh(next);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not switch to the Library preset.',
      );
    } finally {
      switching.current = false;
      setPending(false);
    }
  }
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
  if (gig)
    return (
      <GigStage
        {...gig}
        state={state}
        disabled={disabled || pending}
        error={error || gig.error}
        controllers={controllers}
        entries={entries}
        reading={!known}
        rows={rows}
        choices={choices}
        select={select}
        onRefresh={onRefresh}
      />
    );
  return (
    // With a mouse on a tablet-wide window the header has a second line.
    <div
      className={perform ? 'min-w-0 md:max-lg:pointer-fine:pt-8' : 'min-w-0'}
    >
      {perform && choices.length > 1 && (
        <>
          <Button
            variant="outline"
            className="w-full"
            disabled={disabled || pending}
            onClick={() => setPicker(true)}
          >
            Library · Choose preset
          </Button>
          {picker && (
            <Sheet open onOpenChange={setPicker}>
              <SheetContent onOpenChange={setPicker}>
                <SheetHeader
                  title="Choose preset"
                  description={
                    bankCount +
                    '/' +
                    entries.length +
                    ' bank rigs loaded · Only ready presets are shown'
                  }
                />
                <SheetBody>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setPicker(false);
                      (short ? compact : standard).onCollapsedChange(false);
                    }}
                  >
                    Gapless Bank
                  </Button>
                  <FocusPresetList
                    presets={choices}
                    active={choices.find((p) => p.id === playing)}
                    choose={(p) => void select(p.id)}
                    detail={(p) =>
                      p.id === playing
                        ? 'Playing'
                        : entries.some((e) => e.revision === p.id)
                          ? 'Bank'
                          : 'Library'
                    }
                  />
                </SheetBody>
              </SheetContent>
            </Sheet>
          )}
        </>
      )}
      {!!entries.length && (
        <GaplessBank
          entries={rows}
          setup={perform ? setup : undefined}
          controllers={
            perform
              ? controllers.map((controller) => ({
                  ...controller,
                  mode: controller.assignments.length
                    ? {
                        name: controller.name,
                        automatic: !!controller.profile.auto_scene,
                        chocolate: controller.profile.chocolate,
                        disabled: savingMode,
                        onChange: (value: boolean) =>
                          void saveMode(controller.profile.input, value),
                      }
                    : undefined,
                }))
              : undefined
          }
          onRecall={(id) => void recall(id)}
          disabled={pending || disabled}
          {...(perform && short ? compact : standard)}
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
