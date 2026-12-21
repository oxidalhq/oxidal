// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import {
  FRIDAY_ENTRIES,
  SET_PRESETS,
  SET_SHEETS,
  SET_TRACKS,
} from '../widgets/set-list.data';
import { SetListEditor } from '../widgets/set-list-editor';

/** Library › Set list: the set list editor with the fixture set. */
export function SetListSection() {
  const [entries, setEntries] = useState(FRIDAY_ENTRIES);
  return (
    <SetListEditor
      name="Friday set"
      entries={entries}
      onChange={setEntries}
      presets={SET_PRESETS}
      tracks={SET_TRACKS}
      sheets={SET_SHEETS}
      onPlay={() => {}}
      onPlayFrom={() => {}}
    />
  );
}
