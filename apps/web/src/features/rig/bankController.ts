import type { MidiMap, RigAudioState } from '../../api';

type Control = NonNullable<RigAudioState['control']>;

/** Derive labels from the worker's source order and the saved port identity.
 * A pair changes the hardware page, but only a subsequent program proves which one.
 * @see docs/interface.md
 */
export function bankController(
  profiles: MidiMap['bank_profiles'],
  control?: Control | null,
) {
  const status = control?.midi;
  if (!profiles || !status?.input_ports) return null;
  const ports = status.input_ports;
  const active = profiles.filter((p) => p.chocolate && ports.includes(p.input));
  if (active.length !== 1) return null;
  const profile = active[0]!;
  const source = ports.indexOf(profile.input);
  const connected =
    source === 0 ? status.connected : status.sources?.[source - 1]?.connected;
  const last = status.recent
    ?.slice()
    .reverse()
    .find((event) => {
      const message = event.message;
      return (
        !event.learned &&
        (event.source ?? 0) === source &&
        message.channel === profile.channel &&
        (message.kind === 'program' ||
          message.controller === 2 ||
          message.controller === 3)
      );
    })?.message;
  const program = last?.kind === 'program' ? last.program : null;
  const names = control?.scenes?.scenes ?? [];
  const display = () => {
    if (!connected) return { page: 'Disconnected' };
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
        hint: names.length
          ? 'A+B for scenes'
          : 'This rig has no scenes. Stay on 02 to switch rigs.',
      };
    return {
      page: '01 · Scenes',
      hint: names.length
        ? 'C+D for rigs'
        : 'This rig has no scenes. Press C+D for 02, then A–D for a rig.',
    };
  };
  const { page, hint } = display();
  const scenes =
    page === '01 · Scenes' && names.length
      ? Array.from(
          { length: 4 },
          (_, index) =>
            String.fromCharCode(65 + index) +
            ' · ' +
            (names[index]?.name ?? 'No scene'),
        )
      : [];
  return {
    page,
    hint,
    scenes,
    assignments: profile.entries,
    binding: (entryId: string) =>
      profile.entries
        .flatMap((id, i) =>
          id === entryId ? [String.fromCharCode(65 + i)] : [],
        )
        .join('/'),
  };
}
