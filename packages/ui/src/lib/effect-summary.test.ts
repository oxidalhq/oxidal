// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { effectSummary } from './effect-summary';

const uri = 'https://example.org/effect';

it('uses the summary Oxidal wrote for its own effect', () => {
  const own = 'Holds each note at a steady level; Normal, Harmonic and Mix.';
  expect(
    effectSummary({
      uri: 'urn:oxidal:plugin:sustain#stereo',
      comment: 'Stereo Sustain: it listens to both sides together.',
    }),
  ).toEqual({ short: own, full: own });
});

it('uses the opening words of another maker and keeps the rest', () => {
  const hall = 'A hall-style\nreverb';
  expect(effectSummary({ uri, comment: hall })).toEqual({
    short: 'A hall-style reverb',
    full: 'A hall-style reverb',
  });
  const boost = 'A 2 band\nboost.\n\n*Unofficial notes';
  expect(effectSummary({ uri, comment: boost })).toEqual({
    short: 'A 2 band boost.',
    full: boost,
  });
  const long = 'It repeats what you play. ' + 'More detail. '.repeat(20).trim();
  expect(effectSummary({ uri, comment: long })).toEqual({
    short: 'It repeats what you play.',
    full: long,
  });
});

it('says nothing when the maker says nothing', () => {
  for (const comment of [null, '', '...'])
    expect(effectSummary({ uri, comment })).toBeUndefined();
});
