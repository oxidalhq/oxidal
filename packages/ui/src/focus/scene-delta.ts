// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type Change, describeChange, diffRoutes } from '../lib/route-diff';
import { applyScene } from '../lib/scene';
import type { Session } from './use-rig-history';
export function sceneDelta(s: Session, id: string) {
  const scene = s.sound.scenes.find((m) => m.id === id);
  return scene ? diffRoutes(s.shown, applyScene(s.sound.route, scene)) : [];
}
export function describe(c: Change) {
  if (c.kind !== 'value') return describeChange(c);
  const fmt = (n: number) =>
    Number(n.toPrecision(6)) + (c.unit ? ' ' + c.unit : '');
  return c.blockLabel + ' · ' + c.label + ' ' + fmt(c.from) + ' → ' + fmt(c.to);
}
export function sceneEdits(s: Session) {
  return s.sound.scenes
    .flatMap((m) => {
      const old = s.saved.scenes.find((o) => o.id === m.id);
      if (!old) return [m.name + ' · added'];
      if (m === old) return [];
      // Compare overrides on the same base so preset edits are not counted in every scene.
      const changes = diffRoutes(
        applyScene(s.sound.route, old),
        applyScene(s.sound.route, m),
      );
      return [
        ...(m.name !== old.name ? [old.name + ' → ' + m.name] : []),
        ...changes.map((c) => m.name + ' · ' + describe(c)),
      ];
    })
    .concat(
      s.saved.scenes
        .filter((o) => !s.sound.scenes.some((m) => m.id === o.id))
        .map((o) => o.name + ' · removed'),
    );
}
