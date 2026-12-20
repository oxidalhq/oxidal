import { autoDiscard } from '@oxidal/design-system/lib/rig-preferences';

/**
 * Asks before a Library action replaces the playing preset while it has
 * unsaved edits. The rig header knows what is unsaved and owns the question;
 * without a rig on screen nothing is asked.
 * @see docs/interface.md
 */
type Ask = (name: string) => Promise<boolean>;

let ask: Ask | null = null;

/** The rig header answers while it is mounted. */
export function setUnsavedGuard(next: Ask | null) {
  ask = next;
}

/** Resolves true when it is fine to open `name` in place of the playing preset. */
export function confirmLeavingEdits(name: string): Promise<boolean> {
  return ask && !autoDiscard() ? ask(name) : Promise.resolve(true);
}
