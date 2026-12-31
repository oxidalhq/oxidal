// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { PluginControl } from '../patterns/plugin-panel';

/** "fx_mix" → "Fx mix": the label for a plugin control that has no name of its own. */
export function controlLabel(control: { name?: string; symbol: string }) {
  if (control.name) return control.name;
  const words = control.symbol.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Match the pitch worker's round-to-nearest, including negative half steps.
// Leave the saved raw value intact so disabling Step restores fine tuning.
export function pitchControls(
  uri: string | undefined,
  controls: PluginControl[],
): PluginControl[] {
  if (
    uri !== 'urn:oxidal:plugin:pitch#mono' &&
    uri !== 'urn:oxidal:plugin:pitch#stereo'
  )
    return controls;
  const stepped =
    (controls.find((c) => c.symbol === 'step')?.value ?? 1) >= 0.5;
  return controls.map((c) => {
    if (c.symbol === 'semitones') {
      const value = stepped
        ? Math.sign(c.value) * Math.round(Math.abs(c.value))
        : c.value;
      return {
        ...c,
        value,
        integer: stepped,
        step: stepped ? 1 : 0.01,
        display: undefined,
      };
    }
    if (c.symbol === 'tonality') return { ...c, step: 100 };
    if (c.symbol === 'mix' || c.symbol === 'keep_tone')
      return { ...c, step: 0.01 };
    if (c.symbol === 'glide') return { ...c, step: 10 };
    return c;
  });
}

export function pluginStep(c: PluginControl) {
  return c.step ?? (c.integer ? 1 : (c.max - c.min) / 1000);
}

export function pluginValue(c: PluginControl, value: number) {
  return c.integer ? Math.sign(value) * Math.round(Math.abs(value)) : value;
}
