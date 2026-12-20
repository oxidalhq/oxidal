import type { MidiMap, RigAudioState } from '../../api';

type Control = NonNullable<RigAudioState['control']>;
type Profile = NonNullable<MidiMap['bank_profiles']>[number];
type Display = { page: string; hint?: string };

function chocolatePage(program: number | null, hasScenes: boolean): Display {
  if (program === null)
    return {
      page: 'Page unknown',
      hint: 'Check the pedal display. 01 selects scenes and 02 selects rigs.',
    };
  if (program >= 8) {
    const page = Math.floor(program / 4) + 1;
    return {
      page: `${String(page).padStart(2, '0')} · Unassigned`,
      hint: 'Press A+B until the pedal shows 02, then press A–D for a rig.',
    };
  }
  if (program >= 4)
    return {
      page: '02 · Rigs',
      hint: hasScenes
        ? 'A+B for scenes'
        : 'This rig has no scenes. Stay on 02 to switch rigs.',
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
    const { page, hint }: Display = !connected
      ? { page: 'Disconnected' }
      : profile.chocolate
        ? chocolatePage(program, names.length > 0)
        : customPrograms(profile, program, names.length);
    const letter = (i: number) => String.fromCharCode(65 + i);
    const rigLabel = (i: number) =>
      profile.chocolate ? letter(i) : 'P' + (profile.scenes + i + 1);
    const scenes =
      page === '01 · Scenes' && names.length
        ? Array.from(
            { length: 4 },
            (_, i) => letter(i) + ' · ' + (names[i]?.name ?? 'No scene'),
          )
        : [];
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
        page,
        hint,
        label,
        scenes,
        rigLabel,
        assignments: profile.entries,
        binding: (entryId: string) =>
          profile.entries
            .flatMap((id, i) => (id === entryId ? [rigLabel(i)] : []))
            .join('/'),
      },
    ];
  });
}
