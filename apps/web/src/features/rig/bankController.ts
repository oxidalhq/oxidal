// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { MidiAction, MidiMap, RigAudioState } from '../../api';

type Control = NonNullable<RigAudioState['control']>;
type Profile = NonNullable<MidiMap['bank_profiles']>[number];
type Display = { page: string; hint?: string };

function numberOfPage(program: number) {
  return String(Math.floor(program / 4) + 1).padStart(2, '0');
}
function chocolatePage(
  profile: Profile,
  program: number | null,
  hasScenes: boolean,
): Display {
  const first = profile.auto_scene ? '01' : '02';
  if (program === null)
    return {
      page: 'Page unknown',
      hint: profile.auto_scene
        ? 'Start on 01. A–D select rigs, then scenes on the same page.'
        : 'Check the pedal display. 01 selects scenes and 02 selects rigs.',
    };
  const page = numberOfPage(program);
  if (program >= profile.scenes + profile.entries.length)
    return {
      page: page + ' · Unassigned',
      hint: `Press A+B until the pedal shows ${first}, then press A–D for a rig.`,
    };
  if (program >= profile.scenes)
    return {
      page: page + ' · Rigs',
      hint: !hasScenes
        ? `This rig has no scenes. Stay on ${page} to switch rigs.`
        : profile.auto_scene
          ? 'A–D select rigs. Choose a rig to use its scenes.'
          : 'A–D switch rigs. Return to 01 with A+B for scenes.',
    };
  return {
    page: '01 · Scenes',
    hint: hasScenes
      ? 'C+D for rigs'
      : 'This rig has no scenes. Press C+D for 02, then A–D for a rig.',
  };
}

// Program numbers in the UI start at one. A custom layout has no assumed pages.
function customPrograms(
  profile: Profile,
  program: number | null,
  sceneCount: number,
): Display {
  const { scenes, entries } = profile;
  const page = program === null ? 'Programs' : `P${program + 1}`;
  const rigs = entries.length
    ? `Rigs P${scenes + 1}${entries.length > 1 ? '–P' + (scenes + entries.length) : ''}`
    : '';
  if (program !== null && program >= scenes && !entries[program - scenes])
    return { page: page + ' · Unassigned', hint: rigs };
  if (scenes && !sceneCount)
    return {
      page,
      hint: ['This rig has no scenes.', rigs].filter(Boolean).join(' '),
    };
  if (program !== null && program < scenes && program >= sceneCount)
    return { page: page + ' · No scene', hint: rigs };
  const available = Math.min(scenes, sceneCount);
  return {
    page,
    hint: [
      available ? 'Scenes P1' + (available > 1 ? '–P' + available : '') : '',
      rigs,
    ]
      .filter(Boolean)
      .join(' · '),
  };
}

/** Read every profile independently, in worker input order. Never infer a device
 * model from a USB name or apply a page command to another port.
 * @see docs/library.md#gapless-preset-switching
 */
export function bankControllers(
  profiles: MidiMap['bank_profiles'],
  control?: Control | null,
  roles?: MidiAction['auto_scenes'],
) {
  const status = control?.midi;
  if (!profiles || !status?.input_ports) return [];
  const names = control?.scenes?.scenes ?? [];
  const recent = status.recent?.slice().reverse();
  const multiple = status.input_ports.length > 1;
  return status.input_ports.flatMap((input, source) => {
    const profile = profiles.find((p) => p.input === input);
    if (!profile) return [];
    const connected =
      source === 0 ? status.connected : status.sources?.[source - 1]?.connected;
    const last = recent?.find(
      ({ learned, source: origin, message }) =>
        !learned &&
        (origin ?? 0) === source &&
        message.channel === profile.channel &&
        (message.kind === 'program' ||
          (profile.chocolate &&
            (message.controller === 2 || message.controller === 3))),
    )?.message;
    const program = last?.kind === 'program' ? last.program : null;
    const role =
      connected && profile.auto_scene && names.length
        ? roles?.find(
            (r) => r.input === input && r.rig_session === control?.session,
          )
        : undefined;
    const letter = (i: number) => String.fromCharCode(65 + i);
    const sceneSwitch = (i: number) =>
      profile.chocolate ? letter(i) : 'P' + ((role?.page_start ?? 0) + i + 1);
    const width = profile.chocolate
      ? 4
      : (profile.page_size ?? profile.entries.length);
    const { page, hint }: Display = !connected
      ? { page: 'Disconnected' }
      : role
        ? {
            page: role.awaiting_page
              ? 'Scenes · Page unknown'
              : profile.chocolate
                ? numberOfPage(role.page_start) + ' · Scenes'
                : 'Rig switches · Scenes',
            hint:
              role.selected == null
                ? 'Select a scene, then press it again for rigs.'
                : `Press ${sceneSwitch(role.selected)} again for rigs.`,
          }
        : profile.chocolate
          ? chocolatePage(profile, program, names.length > 0)
          : customPrograms(profile, program, names.length);
    const rigLabel = (i: number) => {
      if (!profile.chocolate) return 'P' + (profile.scenes + i + 1);
      return (
        (profile.entries.length > 4
          ? numberOfPage(profile.scenes + i) + '·'
          : '') + letter(i % 4)
      );
    };
    const count = role
      ? Math.min(
          width,
          profile.scenes + profile.entries.length - role.page_start,
          names.length,
        )
      : page === '01 · Scenes' && names.length
        ? 4
        : 0;
    const scenes = Array.from(
      { length: count },
      (_, i) => sceneSwitch(i) + ' · ' + (names[i]?.name ?? 'No scene'),
    );
    const device = profile.chocolate ? 'Chocolate 1' : input;
    const label = [
      multiple ? 'Input ' + (source + 1) : '',
      device,
      'Ch ' + profile.channel,
      page,
    ]
      .filter(Boolean)
      .join(' · ');
    return [
      {
        source,
        profile,
        name: multiple ? `Input ${source + 1} · ${device}` : device,
        page,
        hint,
        autoScene:
          !connected || !profile.auto_scene || !roles || !profile.entries.length
            ? undefined
            : !role
              ? 'Rigs'
              : role.selected == null
                ? 'Pick a scene'
                : `${sceneSwitch(role.selected)} again → Rigs`,
        label,
        scenes,
        rigLabel,
        assignments: profile.entries,
        binding: (entryId: string) =>
          profile.entries
            .flatMap((id, i) => {
              const offset = profile.scenes + i;
              const inScenePage =
                role &&
                !role.awaiting_page &&
                offset >= role.page_start &&
                offset < role.page_start + width;
              return id === entryId && !inScenePage ? [rigLabel(i)] : [];
            })
            .join('/'),
      },
    ];
  });
}
