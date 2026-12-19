import { useEffect, useMemo, useState } from 'react';

import { type PresetBlock, presetBlocks, type RigDocument } from '../../api';
import { BUFFER_SIZES } from '../../bufferTiming';
import type { IdStep } from '../../rigChain';

/**
 * A quiet estimate of how many TONE3000 blocks a rig plays at once, against
 * the guidance for this device at its saved audio buffer. It is guidance,
 * never a limit: importing, editing and playing stay allowed.
 * @see docs/capacity.md
 */
export type RigLoad = {
  /** TONE3000 blocks in presets that play at once. */
  blocks: number;
  /** The saved audio buffer, in frames. */
  frames: number;
  /** What one stream carries at that buffer, as the Library guides it. */
  guide: number;
  /** The smallest offered buffer that carries `blocks`, if one does. */
  suggestedFrames: number | null;
};

/**
 * TONE3000 blocks one Raspberry Pi 5 plays at once at 64 frames. PROVISIONAL:
 * from the v0.0.14 offline timings on the Pi (about 50 µs of a 1,333 µs
 * buffer per block with the rig playing) with half the buffer kept free, and
 * from the owner's nine-preset rig of about 30 blocks stopping the audio
 * worker at 64 frames. Replace it with the measured curve in docs/capacity.md.
 */
const BLOCKS_AT_64_FRAMES = 12;
/** Offered buffers above this add too much delay to play live. */
const LARGEST_BUFFER = 512;

/** What one stream carries at this buffer, scaled with its length. */
export function rigBlockGuide(frames: number): number {
  return Math.floor((BLOCKS_AT_64_FRAMES * frames) / 64);
}

/** `null` for a regular chain: nothing shows until the estimate passes the guide. */
export function rigLoadFor(
  blocks: number,
  frames: number | null | undefined,
): RigLoad | null {
  if (!frames || blocks <= 0) return null;
  const guide = rigBlockGuide(frames);
  if (blocks <= guide) return null;
  return {
    blocks,
    frames,
    guide,
    suggestedFrames:
      BUFFER_SIZES.filter((f) => f <= LARGEST_BUFFER).find(
        (f) => rigBlockGuide(f) >= blocks,
      ) ?? null,
  };
}

/** The value beside the DSP and CPU readings: how many times the guide. */
export function rigLoadValue(load: RigLoad): string {
  const times = load.blocks / Math.max(1, load.guide);
  return `${times < 10 ? times.toFixed(1) : Math.round(times)}×`;
}

/** The same reading as one plain sentence. */
export function rigLoadLine(load: RigLoad): string {
  const advice = load.suggestedFrames
    ? `A buffer of ${load.suggestedFrames} frames carries it.`
    : 'Remove some blocks or paths, or use a larger buffer.';
  return `About ${load.blocks} TONE3000 blocks play at once. This device carries about ${load.guide} at ${load.frames} frames. ${advice} Playing is still allowed; if audio stops, the rig stays open to edit.`;
}

/** The reading's tooltip. */
export function rigLoadTitle(load: RigLoad): string {
  return `${rigLoadLine(load)} Open Settings › Audio.`;
}

/**
 * TONE3000 blocks in each node that plays. A node saved as bypassed is
 * skipped; a preset the library does not list counts as nothing.
 */
export function tone3000BlocksByNode(
  manifest: RigDocument['manifest'],
  blocksBySha: ReadonlyMap<string, number>,
): Map<string, number> {
  const byNode = new Map<string, number>();
  for (const node of manifest.oxidal?.graph.nodes ?? []) {
    if (node.kind !== 'tone3000' || node.bypassed) continue;
    const instance = manifest.tone3000.instances.find(
      (i) => i.id === node.instance,
    );
    const resource = manifest.resources.find((r) => r.id === instance?.preset);
    byNode.set(node.id, (resource && blocksBySha.get(resource.sha256)) ?? 0);
  }
  return byNode;
}

/** The total over every node that plays. */
export function tone3000Blocks(
  manifest: RigDocument['manifest'],
  blocksBySha: ReadonlyMap<string, number>,
): number {
  let total = 0;
  for (const blocks of tone3000BlocksByNode(manifest, blocksBySha).values())
    total += blocks;
  return total;
}

/** Every block id in these steps, nested splits included. */
const idsOf = (steps: IdStep[]): string[] =>
  steps.flatMap((step) =>
    typeof step === 'string' ? [step] : step.branches.flatMap(idsOf),
  );

/** TONE3000 blocks on one path of a split, nested splits included. */
export function pathBlocks(
  route: IdStep[] | null,
  split: string,
  path: number,
  byNode: ReadonlyMap<string, number>,
): number {
  const find = (steps: IdStep[]): IdStep[] | null => {
    for (const step of steps) {
      if (typeof step === 'string') continue;
      if (step.split === split) return step.branches[path] ?? null;
      for (const branch of step.branches) {
        const inner = find(branch);
        if (inner) return inner;
      }
    }
    return null;
  };
  const steps = route ? find(route) : null;
  return steps
    ? idsOf(steps).reduce((sum, id) => sum + (byNode.get(id) ?? 0), 0)
    : 0;
}

/** The saved preset behind each TONE3000 node, by SHA-256 of its file. */
function presetShas(manifest: RigDocument['manifest']): string[] {
  const shas = new Set<string>();
  for (const instance of manifest.tone3000.instances) {
    const resource = manifest.resources.find((r) => r.id === instance.preset);
    if (resource) shas.add(resource.sha256);
  }
  return [...shas].sort();
}

/**
 * The model blocks of every saved preset the open rig plays, read from the
 * files and kept by SHA-256. Empty until read; a preset that cannot be read
 * is left out, and the Rig draws without it.
 */
export function usePresetBlocks(
  matching: RigDocument | null,
): ReadonlyMap<string, PresetBlock[]> {
  const [blocks, setBlocks] = useState<ReadonlyMap<string, PresetBlock[]>>(
    () => new Map(),
  );
  const key = useMemo(() => {
    try {
      return matching ? presetShas(matching.manifest).join(' ') : '';
    } catch {
      // A hint never stops the Rig from drawing.
      return '';
    }
  }, [matching]);
  useEffect(() => {
    const shas = key ? key.split(' ') : [];
    if (!shas.length) return;
    let live = true;
    void Promise.all(
      shas.map((sha) =>
        Promise.resolve()
          .then(() => presetBlocks(sha))
          .then((read) => [sha, read] as const)
          .catch(() => null),
      ),
    ).then((rows) => {
      if (live) setBlocks(new Map(rows.flatMap((row) => (row ? [row] : []))));
    });
    return () => {
      live = false;
    };
  }, [key]);
  return blocks;
}

/** TONE3000 blocks of each playing node in the open rig; empty until read. */
export function useNodeBlocks(
  matching: RigDocument | null,
): ReadonlyMap<string, number> {
  const blocks = usePresetBlocks(matching);
  return useMemo(() => {
    if (!matching) return new Map<string, number>();
    try {
      return tone3000BlocksByNode(
        matching.manifest,
        new Map([...blocks].map(([sha, rows]) => [sha, rows.length])),
      );
    } catch {
      // A hint never stops the Rig from drawing.
      return new Map<string, number>();
    }
  }, [matching, blocks]);
}

/** TONE3000 blocks that play in the open rig; 0 until the library is read. */
export function useTone3000Blocks(matching: RigDocument | null): number {
  const byNode = useNodeBlocks(matching);
  return useMemo(
    () => [...byNode.values()].reduce((a, b) => a + b, 0),
    [byNode],
  );
}

/** The estimate for the open rig, read again whenever its revision changes. */
export function useRigLoad(
  matching: RigDocument | null,
  frames: number | null | undefined,
): RigLoad | null {
  const blocks = useTone3000Blocks(matching);
  return useMemo(() => rigLoadFor(blocks, frames), [blocks, frames]);
}
