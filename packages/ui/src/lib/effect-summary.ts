// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { oxidalEffectFor } from './oxidal-effects';

export type EffectSummary = {
  short: string;
  /** All of the maker's text, which may be the same. */
  full: string;
};

/** The maker's opening words, or nothing for placeholder dots. */
function opening(comment: string): EffectSummary | undefined {
  const full = comment
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .trim();
  const start = full
    .split(/\n\s*\n/)[0]!
    .replace(/\s+/g, ' ')
    .trim();
  if ((start.match(/\p{L}/gu)?.length ?? 0) < 8) return undefined;
  const sentence = start.length > 140 && /^.{20,}?[.!?](?=\s)/.exec(start)?.[0];
  const short = sentence || start;
  // A line break alone does not make it a longer text.
  return { short, full: full.replace(/\s+/g, ' ') === short ? short : full };
}

/**
 * What an effect does: Oxidal's own summary for its own effects, and only the
 * maker's words for a plug-in made by someone else.
 * @see docs/interface.md
 */
export function effectSummary(plugin: {
  uri: string;
  comment?: string | null;
}): EffectSummary | undefined {
  const own = oxidalEffectFor(plugin.uri)?.summary;
  return own ? { short: own, full: own } : opening(plugin.comment ?? '');
}
