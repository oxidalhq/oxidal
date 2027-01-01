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

/** A value in the words its control asks for: "Off", or percent of 0 to 1.
 * Undefined for an ordinary control, which shows its number and unit. */
export function plainValue(
  control: { percent?: boolean; offAt?: number },
  value: number,
) {
  if (control.offAt === value) return 'Off';
  return control.percent ? `${Math.round(value * 100)} %` : undefined;
}

/** The value someone typed, read the way `plainValue` writes it. */
export function typedValue(
  control: { percent?: boolean; offAt?: number },
  typed: string,
) {
  if (control.offAt !== undefined && /^\s*off\s*$/i.test(typed))
    return control.offAt;
  const n = Number.parseFloat(typed);
  if (!Number.isFinite(n)) return null;
  return control.percent ? n / 100 : n;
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
    // The plugin's own name holds the instruction; the value says it better.
    if (c.symbol === 'tonality')
      return {
        ...c,
        name: 'Tonality',
        step: 100,
        offAt: c.max,
        ...(c.value >= c.max && { display: 'Off' }),
      };
    if (c.symbol === 'mix' || c.symbol === 'keep_tone') {
      const shown = {
        ...c,
        step: 0.01,
        percent: true,
        ...(c.symbol === 'keep_tone' && { offAt: c.min }),
      };
      return { ...shown, display: plainValue(shown, c.value) };
    }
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
