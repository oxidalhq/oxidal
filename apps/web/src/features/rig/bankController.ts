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
  const page = !connected
    ? 'Disconnected'
    : program === null || program >= 8
      ? 'Page unknown'
      : program < 4
        ? '01 · Scenes'
        : '02 · Rigs';
  const scenes = Array.from(
    { length: 4 },
    (_, index) =>
      String.fromCharCode(65 + index) +
      ' · ' +
      (control?.scenes?.scenes[index]?.name ?? '—'),
  );
  return {
    page,
    scenes,
    binding: (entryId: string) =>
      profile.entries
        .flatMap((id, i) =>
          id === entryId ? [String.fromCharCode(65 + i)] : [],
        )
        .join('/'),
  };
}
