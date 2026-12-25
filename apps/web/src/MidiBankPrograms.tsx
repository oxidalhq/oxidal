// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { Caption } from '@oxidal/design-system/components/text';
import { BankPrograms } from '@oxidal/design-system/patterns/bank-programs';
import { SettingDisclosure } from '@oxidal/design-system/patterns/settings-page';

import type { MidiDevices, MidiMap } from './api';
import { stageBank } from './features/library/stageBank';
import { allRigs, type BankEntry, readBank } from './presetChoices';

/** Explicitly select a layout per enabled source. Reload entries when opened.
 * @see docs/interface.md
 */
export function MidiBankPrograms({
  map,
  devices,
  nameOf,
  disabled,
  onSave,
}: {
  map: MidiMap;
  devices: MidiDevices | null;
  nameOf: (revision: string) => string;
  disabled: boolean;
  onSave: (profiles: NonNullable<MidiMap['bank_profiles']>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [bank, setBank] = useState<BankEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void readBank().then(
      (data) => {
        if (active) setBank(data);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [open]);
  if (!map.input) return null;
  const inputs = [
    { input: map.input, channel: map.channel },
    ...(map.extra_inputs ?? []),
  ];
  const profiles = map.bank_profiles ?? [];
  const conflicts = map.entries.filter((entry) =>
    entry.bindings.some(
      (binding) =>
        binding.program != null &&
        !entry.disabled?.some(
          (disabled) =>
            disabled.kind === 'scene' && disabled.program === binding.program,
        ),
    ),
  );
  const rigs = bank?.map((e) => ({ id: e.id, name: nameOf(e.revision) })) ?? [];
  return (
    <SettingDisclosure
      label="Gapless Bank programs"
      caption={
        profiles.length
          ? `${profiles.length} saved · Scene and rig assignments`
          : 'Assign a controller to switch scenes and prepared rigs.'
      }
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setBank(null);
        setFailed(false);
      }}
    >
      {failed ? (
        <Caption role="alert">
          Could not load the bank. Close and reopen to retry.
        </Caption>
      ) : !bank ? (
        <Caption>Loading bank…</Caption>
      ) : (
        <>
          {!!conflicts.length && (
            <Caption role="alert">
              Disable the preset Program mappings in{' '}
              {conflicts.map(({ entry }) => nameOf(entry.id)).join(', ')} before
              assigning bank programs. Keep CC 2 and CC 3 free in preset
              mappings for Chocolate 1.
            </Caption>
          )}
          {inputs.map(({ input, channel }) => (
            <BankPrograms
              key={input + map.revision}
              input={input}
              name={
                devices?.inputs.find((device) => device.id === input)?.name ??
                input
              }
              channel={channel}
              disabled={disabled}
              rigs={rigs}
              readStageLayout={async () => {
                const members = new Set(bank.map((e) => e.revision));
                const saved = (await allRigs()).presets.filter((r) =>
                  members.has(r.revision),
                );
                const pages = await stageBank(saved, bank);
                return pages.flatMap((p) =>
                  p.slots.map((s) => s.entry ?? null),
                );
              }}
              profile={profiles.find((p) => p.input === input)}
              onSave={(profile) =>
                onSave([
                  ...profiles.filter((p) => p.input !== input),
                  ...(profile ? [profile] : []),
                ])
              }
            />
          ))}
          {profiles
            .filter((p) => !inputs.some((i) => i.input === p.input))
            .map((p) => (
              <button
                key={p.input}
                type="button"
                className="min-h-touch text-left text-sm underline"
                disabled={disabled}
                onClick={() => onSave(profiles.filter((other) => other !== p))}
              >
                Remove inactive layout · {p.input}
              </button>
            ))}
        </>
      )}
    </SettingDisclosure>
  );
}
