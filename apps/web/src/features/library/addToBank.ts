import { readKeepReady, writeKeepReady } from '../../presetChoices';

/** Keep device order and the existing entries' settings, including pinned rigs. */
export async function addToBank(revision: string) {
  const saved = await readKeepReady();
  if (saved.includes(revision)) return saved;
  const next = await writeKeepReady([...saved, revision]);
  if (!next.includes(revision))
    throw new Error('The device did not add this rig to Gapless Bank.');
  return next;
}
