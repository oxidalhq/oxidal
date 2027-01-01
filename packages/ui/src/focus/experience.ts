// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Keep links on stable story IDs, even when a section moves in the sidebar.
export const journeys = [
  {
    area: 'Workspace',
    name: 'Read the rig',
    title: 'See the sound at a glance',
    task: 'Identify the sounding preset and scene. Check input, output and processor load.',
    proposal:
      'Keep the path in the centre. Put readings at the ends and mark a lost connection without clearing the graph.',
    question: 'Can you tell a quiet guitar from a stale meter?',
    classic: [
      {
        label: 'Playing',
        id: 'patterns-edge-lanes--playing',
      },
      {
        label: 'Clipping',
        id: 'patterns-edge-lanes--attention',
      },
      {
        label: 'Disconnected',
        id: 'patterns-display-bar--disconnected',
      },
    ],
    focus: [
      {
        label: 'Quiet practice',
        id: 'focus-experience-workspace--quiet-practice',
      },
      {
        label: 'Graph study',
        id: 'rig-layouts-rig-focus--interactive',
      },
    ],
    shared: [
      {
        label: 'Meters',
        id: 'widgets-meter-scenes-preset-strip-tuner--meters',
      },
    ],
  },
  {
    area: 'Workspace',
    name: 'Reach the tools',
    title: 'Keep the controls within reach',
    task: 'Open a tool, pan across a long chain and return to the selected block.',
    proposal:
      'Drag anywhere on the exposed canvas, even below Echo. Pin a block and move the group to the right.',
    question:
      'Can you find the selected block again without changing its sound?',
    classic: [
      {
        label: 'Dock zones',
        id: 'patterns-dock-zones--zones',
      },
      {
        label: 'Phone sheet',
        id: 'patterns-dock-zones--phone-sheet',
      },
    ],
    focus: [
      {
        label: 'Pinned amp and cab',
        id: 'focus-experience-workspace--pinned-amp-and-cab',
      },
      {
        label: 'My controls',
        id: 'focus-experience-workspace--personal-controls',
      },
      { label: 'Live show', id: 'focus-experience-workspace--live-show' },
      {
        label: 'Long chain',
        id: 'rig-layouts-rig-focus--long-chain',
      },
    ],
    shared: [
      {
        label: 'Search',
        id: 'widgets-command-search--open',
      },
    ],
  },
  {
    area: 'Rig',
    name: 'Shape a delay',
    title: 'Dial in the repeats',
    task: 'Set Echo to 420 ms and 18% mix. Bypass, listen, then undo the last edit.',
    proposal:
      'Select Echo once. Time, feedback and mix float above the graph as it moves. Select the number for exact entry.',
    question:
      'Can you pan to another lane and find the same delay without changing its value?',
    classic: [
      {
        label: 'Playing',
        id: 'screens-rig-stage-library--rig-playing',
      },
      {
        label: 'Adjust and add',
        id: 'screens-rig-stage-library--rig-adjust-then-add',
      },
      {
        label: 'History',
        id: 'screens-rig-stage-library--rig-edit-history',
      },
      {
        label: 'Split path',
        id: 'patterns-rig-surface--split-and-join',
      },
    ],
    focus: [
      {
        label: 'Delay and reverb',
        id: 'focus-experience-workspace--delay-and-reverb',
      },
      {
        label: 'Review scene levels',
        id: 'focus-experience-workspace--set-soundcheck',
      },
      { label: 'Soundcheck', id: 'focus-experience-workspace--soundcheck' },
      {
        label: 'Try Echo',
        id: 'rig-layouts-rig-focus--interactive',
      },
      {
        label: 'Long chain',
        id: 'rig-layouts-rig-focus--long-chain',
      },
    ],
    shared: [
      {
        label: 'Chain canvas',
        id: 'widgets-chain-canvas--serial',
      },
    ],
  },
  {
    area: 'Rig',
    name: 'Switch presets',
    title: 'Keep playing through a change',
    task: 'Switch from clean to lead while holding a note. Compare a ready preset with one that needs loading.',
    proposal:
      'Show the confirmed sound while the next rig prepares. If audio switches first, identify the new sound immediately and wait for its graph before allowing edits.',
    question:
      'Does delaying only the graph affect the audio? Check a failed load and a second switch before the first graph arrives.',
    classic: [
      {
        label: 'Preset picker',
        id: 'screens-rig-stage-library--rig-preset-chooser',
      },
      {
        label: 'Protected switch',
        id: 'patterns-rehearsal-set--protected-stage',
      },
    ],
    focus: [
      {
        label: 'Slow graph',
        id: 'focus-rig-preset-switching--slow-graph',
      },
      {
        label: 'Slow sound',
        id: 'focus-rig-preset-switching--slow-sound',
      },
      {
        label: 'Failed load',
        id: 'focus-rig-preset-switching--failed-load',
      },
    ],
    shared: [
      {
        label: 'Loaded presets',
        id: 'widgets-loaded-presets--on-the-bar',
      },
    ],
  },
  {
    area: 'Tones',
    name: 'Find a capture',
    title: 'Choose a sound in place',
    task: 'Try a new amp from TONE3000. Return to the original capture and keep the cab.',
    proposal:
      'Select the amp to see the artwork, creator and capture link. Open the artwork to browse pictures. On supported models, change Lite or Full here or in Preset settings.',
    question:
      'Can you cancel sign-in or a failed load and still identify the sounding capture? The demo uses local samples.',
    classic: [
      {
        label: 'Signed out',
        id: 'patterns-model-browser--signed-out',
      },
      {
        label: 'TONE3000',
        id: 'screens-rig-stage-library--library-tone-3000',
      },
      {
        label: 'Hosted picker',
        id: 'patterns-model-browser--find-on-tone-3000',
      },
      {
        label: 'Local tones',
        id: 'screens-rig-stage-library--library-tones',
      },
    ],
    focus: [
      {
        label: 'Restored TONE3000 rig',
        id: 'focus-experience-workspace--restored-tone',
      },
      {
        label: 'Blocks as gear',
        id: 'focus-experience-workspace--gear-blocks',
      },
      {
        label: 'Capture artwork',
        id: 'focus-experience-workspace--capture-artwork',
      },
      {
        label: 'Preset NAM size',
        id: 'focus-experience-workspace--preset-nam-size',
      },
      { label: 'Local swap', id: 'rig-layouts-rig-focus--interactive' },
    ],
    shared: [
      {
        label: 'Block source',
        id: 'widgets-block-source--facts',
      },
    ],
  },
  {
    area: 'Tones',
    name: 'Choose an effect',
    title: 'Know what you are changing',
    task: 'Swap an LV2 effect, inspect its maker and undo the swap.',
    proposal:
      'Keep the plugin name and maker readable. Open all controls from the same bank. Show a logo only when available and permitted.',
    question:
      'Can you distinguish two instances with the same name and recover the right settings?',
    classic: [
      {
        label: 'Tone chasing',
        id: 'patterns-rig-surface--tone-chasing',
      },
      {
        label: 'Effects',
        id: 'screens-guitars-levels-settings-sheets--settings-effects',
      },
      {
        label: 'Plugins',
        id: 'screens-guitars-levels-settings-sheets--settings-plugins',
      },
      {
        label: 'NAM',
        id: 'screens-guitars-levels-settings-sheets--settings-nam',
      },
    ],
    focus: [
      {
        label: 'Find a capture',
        id: 'focus-experience-workspace--capture-discovery',
      },
      {
        label: 'Build from empty',
        id: 'focus-experience-workspace--build-from-empty',
      },
      {
        label: 'Split, join, split',
        id: 'focus-experience-workspace--split-join-split',
      },
      { label: 'Ten amps', id: 'focus-experience-workspace--nested-ten-amps' },
      {
        label: 'Plugin credits',
        id: 'rig-layouts-rig-focus--plugin-credits',
      },
    ],
    shared: [
      {
        label: 'Block controls',
        id: 'widgets-control-graph--capture-controls',
      },
    ],
  },
  {
    area: 'Tones',
    name: 'Keep a scene',
    title: 'Keep the change for the solo',
    task: 'Try a new sound, change a scene and keep a named version.',
    proposal:
      'Show preset and scene above the path. Label the save destination and explain when a copy is required.',
    question:
      'Can you recover the verse and identify the sounding version after undo?',
    classic: [
      {
        label: 'Scenes',
        id: 'patterns-rig-surface--editing-scenes',
      },
      {
        label: 'Picker',
        id: 'screens-rig-stage-library--rig-preset-chooser',
      },
      {
        label: 'Mine',
        id: 'screens-rig-stage-library--library-mine',
      },
      {
        label: 'Factory',
        id: 'screens-rig-stage-library--library-oxidal',
      },
    ],
    focus: [
      {
        label: 'Edit and recall',
        id: 'focus-experience-workspace--edit-and-recall',
      },
      {
        label: 'Preset settings',
        id: 'focus-experience-workspace--preset-settings',
      },
      {
        label: 'Preview changes',
        id: 'focus-experience-workspace--scene-preview',
      },
      {
        label: 'Switch during playback',
        id: 'focus-experience-workspace--switching-during-playback',
      },
      { label: 'Ten scenes', id: 'focus-experience-workspace--on-stage' },
    ],
    shared: [
      {
        label: 'Scene editor',
        id: 'widgets-scene-editor--four-branches-four-scenes',
      },
    ],
  },
  {
    area: 'Rehearsal',
    name: 'Rehearse',
    title: 'Hear the solo in the song',
    task: 'Loop the chorus. Mute the guitar stem and raise the solo mids while the band plays.',
    proposal:
      'Open the mixer from the song title. Keep time and pause within reach while the pinned EQ edits the guitar alone.',
    question:
      'Does the backing track keep its place and level when you return to Echo?',
    classic: [
      {
        label: 'Backing',
        id: 'screens-rig-stage-library--library-backing',
      },
      {
        label: 'Stem mixer',
        id: 'patterns-stems--split-and-mix',
      },
      {
        label: 'Player',
        id: 'screens-guitars-levels-settings-sheets--player-over-stage',
      },
      {
        label: 'Pinned tools',
        id: 'patterns-tool-dock--open-and-pin',
      },
    ],
    focus: [
      {
        label: 'Loop Solo',
        id: 'focus-experience-workspace--rehearse-section',
      },
      {
        label: 'Try the chorus',
        id: 'experience-rehearsal--chorus',
      },
    ],
    shared: [
      {
        label: 'Stem strips',
        id: 'widgets-transport-position-stems--stem-strips',
      },
    ],
  },
  {
    area: 'Rehearsal',
    name: 'Follow the chart',
    title: 'Read the chorus while playing',
    task: 'Follow the chords and return to the same passage after adjusting the guitar.',
    proposal:
      'Keep the chart alongside the path on wide screens and bring it forward on phones. Leave transport within reach.',
    question:
      'Can you turn a page without changing the scene or resetting the song?',
    classic: [
      {
        label: 'Linked sheet',
        id: 'screens-rig-stage-library--stage-sheet',
      },
      {
        label: 'Two tools',
        id: 'patterns-tool-dock--both-sides',
      },
    ],
    focus: [
      { label: 'Chart in Rig', id: 'focus-experience-workspace--live-show' },
      {
        label: 'Chord cues',
        id: 'experience-rehearsal--chorus',
      },
    ],
    shared: [
      {
        label: 'ChordPro',
        id: 'widgets-chord-sheet--chord-pro',
      },
    ],
  },
  {
    area: 'Rehearsal',
    name: 'Record',
    title: 'Keep a clean take',
    task: 'Find a dry recording and choose the rig for another pass.',
    proposal:
      'Keep the take, playback target and recording state together. Put storage and export beside the take.',
    question:
      'Can you identify the original before reamping and return to the same rig?',
    classic: [
      {
        label: 'DI takes',
        id: 'screens-rig-stage-library--library-di',
      },
      {
        label: 'Stems',
        id: 'screens-rig-stage-library--library-stems',
      },
    ],
    focus: [],
    shared: [
      {
        label: 'Listen to a take',
        id: 'levels-capture-listening--browser-audition',
      },
    ],
  },
  {
    area: 'Stage',
    name: 'Prepare a set',
    title: 'Play the same song twice',
    task: 'Use one preset twice with different scenes, charts and backing mixes.',
    proposal:
      'Give each set entry its own sound, accompaniment and sheet. Expand problems beside the affected entry.',
    question:
      'Can you spot a missing mix without mistaking it for a broken rig?',
    classic: [
      {
        label: 'Set list',
        id: 'screens-rig-stage-library--library-set-list',
      },
      {
        label: 'Mixed entries',
        id: 'patterns-set-list-page--mixed',
      },
      {
        label: 'Songbook',
        id: 'screens-rig-stage-library--library-songbook',
      },
      {
        label: 'Restore conflict',
        id: 'patterns-songbook--conflict',
      },
    ],
    focus: [
      { label: 'Reprise', id: 'focus-experience-workspace--repeated-entry' },
    ],
    shared: [
      {
        label: 'Set list editor',
        id: 'widgets-set-list-editor--friday-set',
      },
    ],
  },
  {
    area: 'Stage',
    name: 'Perform',
    title: 'Follow the chart on stage',
    task: 'Read the chords, change scenes and return to the chart without losing your place.',
    proposal:
      'Make the chart or switches the main surface. Keep the active song, tuner, mute and Protect visible.',
    question:
      'Can you turn a page without triggering a sound change or leaving Perform?',
    classic: [
      {
        label: 'Stage',
        id: 'screens-rig-stage-library--stage-perform',
      },
      {
        label: 'Chart',
        id: 'screens-rig-stage-library--stage-sheet',
      },
      {
        label: 'Switches',
        id: 'screens-rig-stage-library--stage-ten-switches',
      },
      {
        label: 'Controllers',
        id: 'screens-guitars-levels-settings-sheets--settings-midi',
      },
    ],
    focus: [
      { label: 'Perform', id: 'focus-experience-workspace--perform' },
      {
        label: 'Perform and return',
        id: 'focus-experience-workspace--perform-and-return',
      },
      { label: 'Protected show', id: 'focus-experience-workspace--on-stage' },
    ],
    shared: [
      {
        label: 'Tuner',
        id: 'widgets-meter-scenes-preset-strip-tuner--tuner-stage',
      },
    ],
  },
  {
    area: 'Device',
    name: 'Match guitars',
    title: 'Change guitars without a jump',
    task: 'Choose a guitar profile, check input and inspect which sounds need Even Out.',
    proposal:
      'Open input trim and gate from the left meter. Put measured level, output mode and stale readings beside the profile.',
    question:
      'Can you tell guitar trim from a saved level correction before touching either?',
    classic: [
      {
        label: 'Profiles',
        id: 'screens-guitars-levels-settings-sheets--guitars-screen',
      },
      {
        label: 'Even Out',
        id: 'patterns-guitar-tools--even-all',
      },
      {
        label: 'Levels',
        id: 'screens-guitars-levels-settings-sheets--levels-screen',
      },
    ],
    focus: [],
    shared: [
      {
        label: 'Input',
        id: 'widgets-edge-controls--guitar',
      },
    ],
  },
  {
    area: 'Device',
    name: 'Tune the room',
    title: 'Correct the whole mix',
    task: 'Cut boom at soundcheck, then revert the room adjustment.',
    proposal:
      'Open Venue EQ from output. Mark it Whole mix. Keep Save venue and Revert beside the preview.',
    question:
      'Can you tell that this affects both guitar and backing without overwriting the preset?',
    classic: [
      {
        label: 'Output',
        id: 'screens-guitars-levels-settings-sheets--levels-screen',
      },
      {
        label: 'Audio',
        id: 'screens-guitars-levels-settings-sheets--settings-audio',
      },
      {
        label: 'Meters',
        id: 'screens-rig-stage-library--rig-detailed-status',
      },
    ],
    focus: [
      {
        label: 'Compare EQ targets',
        id: 'experience-rehearsal--chorus',
      },
    ],
    shared: [
      {
        label: 'Venue EQ',
        id: 'widgets-venue-eq--flat',
      },
    ],
  },
  {
    area: 'Device',
    name: 'Set up',
    title: 'Get back to sound',
    task: 'Check the connected device, resolve a silent input and find display preferences.',
    proposal:
      'Keep the device at the centre of setup. Show the failed step beside its recovery action. Keep detailed settings one level deeper.',
    question:
      'Can you change the display or inspect CPU load without restarting audio?',
    classic: [
      {
        label: 'No audio',
        id: 'screens-rig-stage-library--rig-no-audio',
      },
      {
        label: 'Settings',
        id: 'screens-guitars-levels-settings-sheets--settings-essentials',
      },
      {
        label: 'Display',
        id: 'screens-guitars-levels-settings-sheets--settings-display',
      },
      {
        label: 'Network',
        id: 'screens-guitars-levels-settings-sheets--settings-network',
      },
      {
        label: 'Account',
        id: 'screens-guitars-levels-settings-sheets--settings-accounts',
      },
      {
        label: 'Device',
        id: 'screens-guitars-levels-settings-sheets--settings-device',
      },
      {
        label: 'Maintenance',
        id: 'screens-guitars-levels-settings-sheets--settings-maintenance',
      },
      {
        label: 'About',
        id: 'screens-guitars-levels-settings-sheets--settings-about',
      },
    ],
    focus: [
      {
        label: 'Setup flow',
        id: 'screens-setup-flow--whole-flow',
      },
      { label: 'Settings in Rig', id: 'focus-experience-workspace--live-show' },
    ],
    shared: [
      {
        label: 'Stream status',
        id: 'widgets-edge-controls--stream',
      },
    ],
  },
];
