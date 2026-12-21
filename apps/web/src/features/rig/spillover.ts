import { createContext } from 'react';

import type { RigDocument } from '../../api';
import type { RigPublish } from '../../generated/contract';
import type { RigViewProps } from './useMixedRigSession';

export const SpilloverContext = createContext<RigViewProps | null>(null);

/** Changes whole-rig recall only. Scene sends belong to the routing graph.
 * @see docs/mixed-engine.md#spillover-and-scene-blend */
export function spilloverEdit(
  opened: RigDocument,
  name: string,
  preserve: boolean,
): RigPublish {
  const manifest = structuredClone(opened.manifest);
  if (!manifest.oxidal)
    throw new Error('Select a mixed rig to change spillover.');
  manifest.name = name;
  manifest.oxidal.recall.tails = preserve ? 'preserve' : 'cut';
  return {
    manifest_json: JSON.stringify(manifest),
    resources: Object.fromEntries(
      manifest.resources.map(({ id }) => [
        id,
        { kind: 'bundle' as const, revision: opened.revision, resource: id },
      ]),
    ),
  };
}
