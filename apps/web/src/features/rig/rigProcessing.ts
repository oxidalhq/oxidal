// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type {
  ProcessingChoice,
  ProcessingInstance,
} from '@oxidal/design-system/patterns/rig-performance';

import type { RigDocument } from '../../api';
import type { NodeAuthoring, RigPublish } from '../../generated/contract';
import { rigNodeLabel } from '../../rigDraft';
import { rigBusy } from './mixedRigViewModel';
import type { RigViewProps } from './useMixedRigSession';

export const processingKey = 'urn:oxidal:processing:1';

export function processingInstances(
  document: RigDocument,
  rows: NodeAuthoring[],
): ProcessingInstance[] {
  const m = document.manifest;
  return m.tone3000.instances.flatMap((instance) => {
    if (instance.partition) return [];
    const node = m.oxidal?.graph.nodes.find((n) => n.instance === instance.id);
    if (!node) return [];
    const settings =
      rows.find((row) => row.node === node.id)?.status.settings ?? [];
    const rate = settings.find((p) => p.target === 'osFactor')?.value;
    const enabled = settings.find((p) => p.target === 'osEnabled')?.value;
    const blocks = settings.flatMap((p) => {
      const match = /^block:(.+):slimSize$/.exec(p.target);
      return match
        ? [
            {
              id: match[1]!,
              name: p.label.split(' · ').at(-1) || match[1]!,
              size: p.value,
            },
          ]
        : [];
    });
    return [
      {
        id: instance.id,
        name: rigNodeLabel(document, node.id) ?? blocks[0]?.name ?? node.id,
        rate:
          enabled === 0
            ? 'Off'
            : enabled !== 1
              ? undefined
              : rate === 1
                ? '8×'
                : rate === 0.5
                  ? '4×'
                  : rate === 0
                    ? '2×'
                    : undefined,
        blocks,
      },
    ];
  });
}

/** Why the playing rig's processing cannot change now, if anything. */
export function processingBlocked(
  vm: RigViewProps['vm'],
  rig: RigViewProps['rig'],
) {
  if (vm.protected) return 'Turn off Protect to change rig performance.';
  if (!vm.running) return 'Start this rig to change processing.';
  if (vm.draftCount || rig.sceneSharing.conflict || rig.edit)
    return 'Finish the current edit before changing processing.';
  if (rigBusy(vm, rig)) return 'Wait for the rig to finish loading.';
  return undefined;
}

/** Store a reversible preference separately from source settings and captures.
 * @see docs/performance.md */
export function processingEdit(
  opened: RigDocument,
  name: string,
  choice: ProcessingChoice,
): RigPublish {
  const manifest = structuredClone(opened.manifest);
  manifest.name = name;
  manifest.requiredExtensions = manifest.requiredExtensions.filter(
    (k) => k !== processingKey,
  );
  delete manifest.extensions[processingKey];
  if (
    choice.enabled ||
    choice.target_frames != null ||
    choice.nam_size != null ||
    choice.oversampling != null ||
    choice.instances
  ) {
    manifest.extensions[processingKey] = choice;
    manifest.requiredExtensions.push(processingKey);
  }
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
