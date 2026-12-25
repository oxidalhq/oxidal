// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

export const atlas = [
  { title: 'Studio Clean', cue: 'Play clean chords under the band' },
  { title: 'Funk', cue: 'Mute quickly for a dry attack' },
  { title: 'Chime', cue: 'Let the high strings ring' },
  { title: 'Edge', cue: 'Dig in for combo breakup' },
  { title: 'Classic Rock', cue: 'Strum both stacks for crunch' },
  { title: 'Modern Rock', cue: 'Mute low strings for tighter riffs' },
  { title: 'Lead', cue: 'Hold the melody above the stack' },
  { title: 'Big Finish', cue: 'Let the final chord fill the hall' },
];
export const bank = [
  {
    recipe: 'CR-02',
    slot: '1A',
    name: 'Beefy Blues Stack',
    scenes: [
      { title: 'Glass Clean', cue: 'Neck or middle pickup · Let chords ring' },
      { title: 'Push', cue: 'Dig in to bring out the stack' },
      { title: 'Brutal', cue: 'Bridge pickup · Palm mute low strings' },
      { title: 'Wah Lead', cue: 'Parked wah · Sweep Position on bends' },
    ],
    opening: 0,
  },
  {
    recipe: 'CL-06',
    slot: '1B',
    name: 'Velvet Hollow',
    scenes: [
      { title: 'Warm', cue: 'Play soft chords on the plain amp' },
      { title: 'Tremble', cue: 'Let slow tremolo carry the chords' },
      { title: 'Chop', cue: 'Mute between bright rhythm chops' },
      { title: 'Solo', cue: 'Pick out a single melody' },
    ],
    opening: 0,
  },
  {
    recipe: 'RK-04',
    slot: '1C',
    name: 'Vocal Lead',
    scenes: [
      { title: 'Rhythm', cue: 'Play chords on the plain stack' },
      { title: 'Lead', cue: 'Hold the note for Sustain' },
      { title: 'Wah', cue: 'Bend into the parked wah' },
      { title: 'Thick', cue: 'Play single notes over the low octave' },
    ],
    opening: 1,
  },
  {
    recipe: 'MT-24',
    slot: '1D',
    name: 'Punch Channel',
    scenes: [
      { title: 'Blue', cue: 'Vary pick pressure for dynamics' },
      { title: 'Green', cue: 'Accent the rhythm' },
      { title: 'Red', cue: 'Hold bends on the boosted channel' },
      { title: 'Chug', cue: 'Palm mute short low notes' },
    ],
    opening: 0,
  },
  {
    recipe: 'CL-21',
    slot: '2A',
    name: 'Island Skank',
    scenes: [
      { title: 'Skank', cue: 'Cut each chord short' },
      { title: 'Echo', cue: 'Leave space for long repeats' },
      { title: 'Dub', cue: 'Stop playing and let the echo trail' },
      { title: 'Lead', cue: 'Pick a melody above the rhythm' },
    ],
    opening: 0,
  },
  {
    recipe: 'CL-11',
    slot: '2B',
    name: 'Brass Lamp',
    scenes: [
      { title: 'Clean', cue: 'Play lightly on the clean amp' },
      { title: 'Bloom', cue: 'Strum full chords into both amps' },
      { title: 'Crunch', cue: 'Dig into the driven amp' },
      { title: 'Solo', cue: 'Play single notes over the band' },
    ],
    opening: 0,
  },
  {
    recipe: 'CR-09',
    slot: '2C',
    name: 'Ringing Hollow',
    scenes: [
      { title: 'Ring', cue: 'Pick through the chord' },
      { title: 'Tremble', cue: 'Hold chords through the tremolo' },
      { title: 'Hollow', cue: 'Dig into the riff' },
      { title: 'Wash', cue: 'Leave room for the long echo' },
    ],
    opening: 0,
  },
  {
    recipe: 'RK-05',
    slot: '2D',
    name: 'Brit Wall',
    scenes: [
      { title: 'Verse', cue: 'Play loose open chords' },
      { title: 'Wall', cue: 'Strum big chords hard' },
      { title: 'Lead', cue: 'Leave gaps for short tape echoes' },
      { title: 'Echo', cue: 'Play softly between repeats' },
    ],
    opening: 1,
  },
  {
    recipe: 'ST-07',
    slot: '3A',
    name: 'Blue Hammer',
    scenes: [
      { title: 'Thick', cue: 'Roll back guitar volume to clean up' },
      { title: 'Blues', cue: 'Play bends on the warm combo' },
      { title: 'Brutal', cue: 'Palm mute for a tight attack' },
      { title: 'Lead', cue: 'Sweep Position · Let the echo answer' },
    ],
    opening: 0,
  },
  {
    recipe: 'AR-13',
    slot: '3B',
    name: 'Southern Twin Leads',
    scenes: [
      { title: 'Rhythm', cue: 'Back off for rhythm chords' },
      { title: 'Lead', cue: 'Pick out the melody' },
      { title: 'Harmony', cue: 'Major third above · Check the key' },
      { title: 'Clean', cue: 'Ease back for clean chords' },
    ],
    opening: 0,
  },
  {
    recipe: 'AR-02',
    slot: '3C',
    name: 'Flange And Wah Dirt',
    scenes: [
      { title: 'Riff', cue: 'Play the riff on the amp alone' },
      { title: 'Wah', cue: 'Half-open wah · Hold the bend' },
      { title: 'Swirl', cue: 'Let the wide chorus ring' },
      { title: 'Lead', cue: 'Leave space for the echo' },
    ],
    opening: 1,
  },
  {
    recipe: 'RK-02',
    slot: '3D',
    name: 'Northern Lights',
    scenes: [
      { title: 'Ballad', cue: 'Let clean chords shimmer' },
      { title: 'Rock', cue: 'Pick bright rhythm figures' },
      { title: 'Lead', cue: 'Leave gaps for short echoes' },
      { title: 'Anthem', cue: 'Sustain chords into the hall' },
    ],
    opening: 0,
  },
  {
    recipe: 'CL-20',
    slot: '4A',
    name: 'Tailgate Twang',
    scenes: [
      { title: 'Strum', cue: 'Strum lightly over the slapback' },
      { title: 'Slap', cue: 'Pick short single-note licks' },
      { title: 'Snarl', cue: 'Push the amp with a strong attack' },
      { title: 'Surf', cue: 'Hold notes through spring and tremolo' },
    ],
    opening: 0,
  },
  {
    recipe: 'CL-13',
    slot: '4B',
    name: 'Glass House',
    scenes: [
      { title: 'Jangle', cue: 'Ring out open chords' },
      { title: 'Shiver', cue: 'Hold chords through tremolo' },
      { title: 'Dig', cue: 'Dig in for breakup' },
      { title: 'Echo', cue: 'Pick to the dotted repeat' },
    ],
    opening: 0,
  },
  {
    recipe: 'CL-15',
    slot: '4C',
    name: 'Wide Open',
    scenes: [
      { title: 'Twang', cue: 'Pick near the bridge for twang' },
      { title: 'Slap', cue: 'Play short licks over slapback' },
      { title: 'Drive', cue: 'Dig in for gritty lead lines' },
      { title: 'Soft', cue: 'Play softly under the verse' },
    ],
    opening: 0,
  },
  {
    recipe: 'CL-08',
    slot: '4D',
    name: 'Spring Tide',
    scenes: [
      { title: 'Ripple', cue: 'Use a light touch on clean chords' },
      { title: 'Wave', cue: 'Hold notes through fast tremolo' },
      { title: 'Crash', cue: 'Slide into the spring reverb' },
      { title: 'Calm', cue: 'Play quietly with less reverb' },
    ],
    opening: 0,
  },
  {
    recipe: 'AR-18',
    slot: '5A',
    name: 'Open Chord Swagger',
    scenes: [
      { title: 'Riff', cue: 'Let open chords crunch' },
      { title: 'Chorus', cue: 'Hit the chorus harder' },
      { title: 'Solo', cue: 'Take the lead over the rhythm' },
      { title: 'Clean', cue: 'Roll back guitar volume' },
    ],
    opening: 0,
  },
  {
    recipe: 'AR-21',
    slot: '5B',
    name: 'Throbbing Vibe Blues',
    scenes: [
      { title: 'Vibe', cue: 'Let chords pulse slowly' },
      { title: 'Fast', cue: 'Ride the faster pulse for the solo' },
      { title: 'Dry', cue: 'Pick a tight riff without vibe' },
      { title: 'Lead', cue: 'Hold the lead over slow pulses' },
    ],
    opening: 0,
  },
  {
    recipe: 'CR-10',
    slot: '5C',
    name: 'Violet Fog',
    scenes: [
      { title: 'Stack', cue: 'Ease back on guitar volume' },
      { title: 'Fuzz', cue: 'Dig into the fuzz' },
      { title: 'Wah', cue: 'Mid-sweep wah · Bend slowly' },
      { title: 'Octave', cue: 'Play high single notes over the octave' },
    ],
    opening: 0,
  },
  {
    recipe: 'AR-42',
    slot: '5D',
    name: 'Gated Fuzz Art Pop',
    scenes: [
      { title: 'Clean', cue: 'Play dry chords on the combo' },
      { title: 'Fuzz', cue: 'Stop each note sharply' },
      { title: 'Synth', cue: 'Play single notes over the low octave' },
      { title: 'Lead', cue: 'Leave gaps for the short echo' },
    ],
    opening: 0,
  },
  {
    recipe: 'CL-05',
    slot: '6A',
    name: 'Studio Rack',
    scenes: [
      { title: 'Clean', cue: 'Pick clean rhythm chords' },
      { title: 'Wide', cue: 'Let ballad chords ring' },
      { title: 'Edge', cue: 'Dig into warm crunch' },
      { title: 'Lead', cue: 'Hold notes through compression' },
    ],
    opening: 0,
  },
  {
    recipe: 'CR-12',
    slot: '6B',
    name: 'Desert Highway',
    scenes: [
      { title: 'Arpeggio', cue: 'Pick arpeggios through chorus' },
      { title: 'Strum', cue: 'Strum with lighter chorus' },
      { title: 'Solo', cue: 'Pause for the echo' },
      { title: 'Twins', cue: 'Play slow single-note melodies' },
    ],
    opening: 0,
  },
  {
    recipe: 'RK-12',
    slot: '6C',
    name: 'Arena Voice',
    scenes: [
      { title: 'Chime', cue: 'Strum open chords' },
      { title: 'Drive', cue: 'Push the rhythm riff' },
      { title: 'Lead', cue: 'Sustain a high melody' },
      { title: 'Ballad', cue: 'Let chorus and hall fill the gaps' },
    ],
    opening: 0,
  },
  {
    recipe: 'RK-08',
    slot: '6D',
    name: 'Shimmer Arena',
    scenes: [
      { title: 'Verse', cue: 'Pick lightly at breakup' },
      { title: 'Chorus', cue: 'Strum into heavy crunch' },
      { title: 'Lead', cue: 'Leave space for slow echoes' },
      { title: 'Ballad', cue: 'Hold wide chorus chords' },
    ],
    opening: 0,
  },
  {
    recipe: 'MT-02',
    slot: '7A',
    name: 'Odd Meter Suite',
    scenes: [
      { title: 'Clean', cue: 'Pick clean chorused chords' },
      { title: 'Rhythm', cue: 'Mute tightly between accents' },
      { title: 'Lead', cue: 'Pick to the dotted echo' },
      { title: 'Solo', cue: 'Leave room for the long tail' },
    ],
    opening: 0,
  },
  {
    recipe: 'AR-34',
    slot: '7B',
    name: 'Bloom Chorus Crunch',
    scenes: [
      { title: 'Verse', cue: 'Let the slow chorus move' },
      { title: 'Chorus', cue: 'Dig into the stack' },
      { title: 'Solo', cue: 'Pause between lead phrases' },
      { title: 'Blend', cue: 'Strum both amps for the final chorus' },
    ],
    opening: 0,
  },
  {
    recipe: 'AR-06',
    slot: '7C',
    name: 'Dark Art Metal',
    scenes: [
      { title: 'Rhythm', cue: 'Mute between high-gain riffs' },
      { title: 'Lead', cue: 'Pick out a boosted melody' },
      { title: 'Flange', cue: 'Let the slow flange sweep' },
      { title: 'Space', cue: 'Let lead notes ring into reverb' },
    ],
    opening: 2,
  },
  {
    recipe: 'MT-03',
    slot: '7D',
    name: 'Clear Skies',
    scenes: [
      { title: 'Wash', cue: 'Hold chords through the shimmer' },
      { title: 'Rhythm', cue: 'Pick tight low-string figures' },
      { title: 'Lead', cue: 'Leave gaps for the dotted echo' },
      { title: 'Sky', cue: 'Sustain the final chord' },
    ],
    opening: 0,
  },
  {
    recipe: 'CL-10',
    slot: '8A',
    name: 'Sunday Hymn',
    scenes: [
      { title: 'Verse', cue: 'Pick softly into the short hall' },
      { title: 'Pulse', cue: 'Play against the dotted eighth' },
      { title: 'Swell', cue: 'Hold chords for the shimmer' },
      { title: 'Lift', cue: 'Lift the melody for the climax' },
    ],
    opening: 0,
  },
  {
    recipe: 'WS-01',
    slot: '8B',
    name: 'Open Heavens',
    scenes: [
      { title: 'Rhythm', cue: 'Play tight clean rhythm' },
      { title: 'Dotted', cue: 'Pick against the dotted echo' },
      { title: 'Pad', cue: 'Let each chord swell in slowly' },
      { title: 'Lift', cue: 'Hold the high notes into the hall' },
    ],
    opening: 0,
  },
  {
    recipe: 'ST-02',
    slot: '8C',
    name: 'Parade Echo',
    scenes: [
      { title: 'Parade', cue: 'Play short notes against the echo' },
      { title: 'Drone', cue: 'Hold notes through the slow filter' },
      { title: 'Pick', cue: 'Accent the dry pick attack' },
      { title: 'Spinning', cue: 'Dig into fuzz as the sweep speeds up' },
    ],
    opening: 0,
  },
  {
    recipe: 'SG-01',
    slot: '8D',
    name: 'Wall Of Haze',
    scenes: [
      { title: 'Shimmer', cue: 'Leave room for the shimmer tail' },
      { title: 'Haze', cue: 'Let fuzz sustain the chord' },
      { title: 'Wall', cue: 'Strum once and let the tail build' },
      { title: 'Glide', cue: 'Bend chords with the slow vibrato' },
    ],
    opening: 0,
  },
];

// Match the authored recipe and scene name. Reordering a bank never changes its cues.
export function playingCue(recipe: unknown, name?: string) {
  const guides =
    recipe === 'EXT-01'
      ? atlas
      : bank.find((row) => row.recipe === recipe)?.scenes;
  return guides?.find((row) => row.title === name)?.cue;
}
