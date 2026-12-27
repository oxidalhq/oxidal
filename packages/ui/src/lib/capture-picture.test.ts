// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { glyphFor } from './block-glyphs';
import { capturePicture } from './capture-picture';

it('draws the kind of gear a capture is, and an amp when nothing says', () => {
  expect(capturePicture(glyphFor('pedal', 'Morning drive'))).toBe('pedal');
  expect(capturePicture(glyphFor('amp-cab', 'Combo'))).toBe('rig');
  expect(capturePicture(glyphFor('', 'My fuzz capture'))).toBe('pedal');
  expect(capturePicture(glyphFor('ir', 'Closed back'))).toBe('cab');
  expect(capturePicture(glyphFor('', 'bought-file-03'))).toBe('amp');
  expect(capturePicture()).toBe('amp');
});
