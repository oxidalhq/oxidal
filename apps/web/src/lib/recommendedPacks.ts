// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** The packs that complete the most Oxidal sounds, in installation order.
 * @see docs/factory-collection.md
 */
export const RECOMMENDED_PACKS = [
  'guitarix',
  'x42',
  'mda',
  'dragonfly',
  // Last: Ubuntu 26.04 no longer has it, and a failed pack ends the queue.
  'invada',
] as const;

/** The packs each Oxidal sound needs. Loaded on demand: the catalogue is large. */
export async function packsPerSound(): Promise<string[][]> {
  const [{ allFactoryRecipes }, { factoryRequiredPacks }] = await Promise.all([
    import('../factoryCatalog'),
    import('../factoryMetadata'),
  ]);
  return allFactoryRecipes.map(factoryRequiredPacks);
}

/** How many sounds have every effect they need with these packs. */
export function readySounds(
  needed: readonly (readonly string[])[],
  installed: ReadonlySet<string>,
): number {
  return needed.filter((packs) => packs.every((pack) => installed.has(pack)))
    .length;
}
