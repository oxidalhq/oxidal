// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

const OPEN_MIDI_KEY = 'oxidal-open-midi-assignments';
const OPEN_MIDI_EVENT = 'oxidal-open-midi-assignments';

/** Opens the sounding preset's MIDI assignments after Library -> Rig navigation. */
export function requestMidiAssignments() {
  try {
    sessionStorage.setItem(OPEN_MIDI_KEY, 'true');
  } catch {
    // The same-tab event still works when browser storage is unavailable.
  }
  window.dispatchEvent(new Event(OPEN_MIDI_EVENT));
}

export function subscribeMidiAssignments(open: () => void) {
  function show() {
    // The editor is already mounted. Don't replay this request on recall.
    consumeMidiAssignmentRequest();
    open();
  }
  window.addEventListener(OPEN_MIDI_EVENT, show);
  if (consumeMidiAssignmentRequest()) open();
  return () => window.removeEventListener(OPEN_MIDI_EVENT, show);
}

function consumeMidiAssignmentRequest() {
  try {
    if (sessionStorage.getItem(OPEN_MIDI_KEY) !== 'true') return false;
    sessionStorage.removeItem(OPEN_MIDI_KEY);
    return true;
  } catch {
    return false;
  }
}
