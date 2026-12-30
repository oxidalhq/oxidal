// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { RigControl } from '../../api';
import type { SceneDraft } from './mixedRigViewModel';

type Target = RigControl['target'];
/** The knobs turned on this screen while one scene played. */
export type TurnedInScene = {
  session: string;
  scene: string;
  values: Map<string, number>;
};
type Playing = {
  controls: RigControl[];
  scenes?: {
    scenes: {
      id: string;
      controls?: { node: string; symbol: string; value: number }[] | null;
      native_controls?:
        { node: string; parameter: string; value: number }[] | null;
    }[];
  } | null;
};

/** Only effect and amp settings: switching a block or a path is playing. */
export function turnedKey(target: Target): string | null {
  if (target.kind === 'lv2') return `lv2:${target.node}:${target.symbol}`;
  if (target.kind === 'native')
    return `native:${target.node}:${target.parameter}`;
  return null;
}

/** Reads what the turned knobs hold now. */
export function readTurned(turned: TurnedInScene, controls: RigControl[]) {
  for (const control of controls) {
    const key = turnedKey(control.target);
    if (key && turned.values.has(key)) turned.values.set(key, control.value);
  }
}

/**
 * A scene brings its own knob values, so choosing another one takes away what
 * was turned in this one. This keeps those values with the scene they were
 * turned in, as Update scene does. Returns null when nothing would be lost.
 */
export function keepTurned(
  turned: TurnedInScene,
  playing: Playing,
  draft: SceneDraft | null,
): SceneDraft | null {
  const scene = playing.scenes?.scenes.find((s) => s.id === turned.scene);
  if (!scene) return null;
  const mine = draft?.session === turned.session ? draft : null;
  let lost = false;
  const keep = <T extends { value: number }>(
    values: T[],
    key: (value: T) => string,
  ) =>
    values.map((held) => {
      const value = turned.values.get(key(held)) ?? held.value;
      if (Math.abs(value - held.value) <= 1e-6) return held;
      lost = true;
      return { ...held, value };
    });
  const controls = keep(
    mine?.controls?.[scene.id] ?? scene.controls ?? [],
    (c) => `lv2:${c.node}:${c.symbol}`,
  );
  const native = keep(
    mine?.native_controls?.[scene.id] ?? scene.native_controls ?? [],
    (c) => `native:${c.node}:${c.parameter}`,
  );
  if (!lost) return null;
  return {
    ...(mine ?? { session: turned.session, gains: {} }),
    controls: {
      ...mine?.controls,
      ...(controls.length ? { [scene.id]: controls } : {}),
    },
    native_controls: {
      ...mine?.native_controls,
      ...(native.length ? { [scene.id]: native } : {}),
    },
  } as SceneDraft;
}
