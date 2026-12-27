// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useMemo, useState } from 'react';

import { type PresetBlock, rigBlocks, type RigDocument } from '../../api';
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
  /** What one stream carries at that buffer, from the measured cost. */
  guide: number;
  /** The smallest offered buffer that carries `blocks`, if one does. */
  suggestedFrames: number | null;
};

/**
 * What a TONE3000 model costs one Raspberry Pi 5 core, MEASURED on the nine
 * v0.0.14 factory presets (30 models) playing together in one rig, at 48 kHz:
 * the audio callback took 3,125 µs at 128 frames and 4,811 µs at 256 frames,
 * and 2,263 µs at 64 frames. That fits a fixed cost per model per callback
 * plus a cost per frame, so a bigger buffer helps less than its length
 * suggests: the work is bound by the processor, not by the buffer.
 * @see docs/capacity.md
 */
const CALLBACK_US_PER_MODEL = 48;
const FRAME_US_PER_MODEL = 0.44;
/** Share of the buffer's time the guide fills, keeping the rest for jitter. */
const TARGET_LOAD = 0.6;
const SAMPLE_RATE = 48000;
/** Offered buffers above this add too much delay to play live. */
const LARGEST_BUFFER = 512;

/** What one stream carries at this buffer, from the measured cost. */
export function rigBlockGuide(
  frames: number,
  sampleRate = SAMPLE_RATE,
): number {
  const bufferUs = (frames * 1_000_000) / sampleRate;
  const perModelUs = CALLBACK_US_PER_MODEL + FRAME_US_PER_MODEL * frames;
  return Math.floor((TARGET_LOAD * bufferUs) / perModelUs);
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

/** The estimate as one plain sentence. */
export function rigLoadLine(load: RigLoad): string {
  const advice = load.suggestedFrames
    ? `A buffer of ${load.suggestedFrames} frames carries it.`
    : 'Remove some blocks, or put presets that play in turn into scenes and let the silent ones sleep.';
  return `About ${load.blocks} TONE3000 blocks play at once. This device carries about ${load.guide} at ${load.frames} frames. ${advice} Playing is still allowed; if audio stops, the rig stays open to edit.`;
}

/** The same, with where to change the buffer. */
export function rigLoadTitle(load: RigLoad): string {
  return `${rigLoadLine(load)} Open Settings › Audio.`;
}

/**
 * TONE3000 blocks in each node that plays. A node saved as bypassed is
 * skipped; a preset that has not been read counts as nothing.
 */
function tone3000BlocksByNode(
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
 * The model blocks of every preset the open rig carries, by SHA-256. Empty
 * until read; when they cannot be read, the Rig draws without them.
 */
export function usePresetBlocks(
  matching: RigDocument | null,
): ReadonlyMap<string, PresetBlock[]> {
  const [blocks, setBlocks] = useState<ReadonlyMap<string, PresetBlock[]>>(
    () => new Map(),
  );
  const revision = useMemo(() => {
    try {
      return matching && presetShas(matching.manifest).length
        ? matching.revision
        : '';
    } catch {
      // A hint never stops the Rig from drawing.
      return '';
    }
  }, [matching]);
  useEffect(() => {
    if (!revision) return;
    let live = true;
    void Promise.resolve()
      .then(() => rigBlocks(revision))
      .then((read) => {
        if (live) setBlocks(read);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [revision]);
  return blocks;
}

/** What is on the rig, bypassed blocks included. */
export type RigParts = { nams: number; irs: number; effects: number };

/** `null` until every preset on the rig has been read. */
export function rigParts(
  manifest: RigDocument['manifest'],
  blocks: ReadonlyMap<string, PresetBlock[]>,
): RigParts | null {
  const internal = manifest.extensions['urn:oxidal:authoring']?.internal_nodes;
  const parts: RigParts = { nams: 0, irs: 0, effects: 0 };
  for (const node of manifest.oxidal?.graph.nodes ?? []) {
    if (Array.isArray(internal) && internal.includes(node.id)) continue;
    if (node.kind === 'lv2') parts.effects++;
    if (node.kind !== 'tone3000') continue;
    const instance = manifest.tone3000.instances.find(
      (i) => i.id === node.instance,
    );
    const resource = manifest.resources.find((r) => r.id === instance?.preset);
    const read = resource && blocks.get(resource.sha256);
    if (!read) return null;
    for (const block of read) {
      if (block.kind === 'nam') parts.nams++;
      else if (block.kind === 'ir') parts.irs++;
    }
  }
  return parts;
}

/** "4 NAM · 3 FX"; undefined when the rig has neither. */
export function rigPartsValue({ nams, effects }: RigParts): string | undefined {
  return (
    [nams && `${nams} NAM`, effects && `${effects} FX`]
      .filter(Boolean)
      .join(' · ') || undefined
  );
}

/** The full count, cab IRs included, as one plain sentence. */
export function rigPartsTitle({ nams, irs, effects }: RigParts): string {
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  return `On this rig, bypassed blocks included: ${count(nams, 'NAM')}, ${count(irs, 'IR')} and ${count(effects, 'effect')}.`;
}

/** What is on the open rig, or null while that is being read. */
export function useRigParts(matching: RigDocument | null): RigParts | null {
  const blocks = usePresetBlocks(matching);
  return useMemo(() => {
    if (!matching) return null;
    try {
      return rigParts(matching.manifest, blocks);
    } catch {
      // A hint never stops the Rig from drawing.
      return null;
    }
  }, [matching, blocks]);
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
