# Oxidal 1.12.0

## Features

- thicken Beefy Blues Stack and Blue Hammer with the new pedals
- flip a path or hold it back in a recipe
- line up and level parallel paths with Align and Match
- compare the paths of a split in the background
- hold a path back by a saved delay
- colour the cables of the playing scene and fade silent paths
- engrave the Oxidal and LV2 logos on their pedals

## Documentation

- keep the lows of a lead sound with Mix near 60
- bring the guide up to date on start-up and heavy presets

# Oxidal 1.11.0

## Features

- offer Lite when the playing preset is too heavy

## Fixes

- reopen an unsaved copy after a restart

# Oxidal 1.10.0

## Features

- let listen play softer or harder and tell when to check soft playing
- play a preset softer or harder on request and report the level used
- check the sound of presets saved on a development Pi
- let free space be the only limit on presets and captures
- let free space be the only limit on sheets
- let a recipe set the level at any point of a chain, up to 12 dB
- add Oxidal Hum
- add Oxidal Overdrive
- add Oxidal EQ
- add Oxidal Compressor
- review the layout and scenes of a preset
- tell agents where each Oxidal pedal belongs
- add Oxidal Gate

## Fixes

- name the real knobs, choices and scenes in a refusal
- notice more blocks that Hum and Gate should come before
- find effects by the words players use
- leave a scene without changed knobs as it is
- say when a preset cannot be measured instead of asking to wait
- refuse a change that would drop what was saved since
- play an imported dry recording as hard as a calibrated guitar
- keep an old factory sound's gain and opening scene in its copy
- leave room under gear for long names
- keep the map visible behind the side readings
- ask before setting aside loaded presets that have unsaved changes
- remember the presets set aside when another one fails to load
- say when an edited preset opens on another scene
- keep how hard each scene drives the amp, and its level, in an edited preset
- see when scenes drive the amp differently
- stop when the Pi helper does not list every effect
- refuse a scene that moves a knob of an effect with latency

## Documentation

- name the new pedals in the words players use
- say which threshold to try when hiss stays
- place the gate before the drive everywhere
- say how loud hiss can be before the gate stays open
- say how to keep scene changes and gates clean
- test the gate and compressor with soft playing, with measured settings
- put the gate before the amp, as measured on the Pi
- say where each pedal goes and what to change first
- credit the compressor paper only for what it says

## Other changes

- name the scene list type, so the Linux lint passes
- move main only after GitHub's checks pass, with pnpm push:main
- run the Mac checks apart, so a missing Mac does not fail CI
- wait for the map's first zoom before changing presets
- wait for the page before reopening Save copy and after rotating
- check contrast after colours have settled
- listen to a small preset in every native build
- show every Oxidal pedal in each block style
- match each reference to a numbered source
- refresh the guide pages from the product docs

# Oxidal 1.9.0

## Features

- offer four sizes on a wide screen and fill it in full screen
- say the next footswitch press and MIDI trouble on phones
- draw blocks as amps, cabs and pedals
- keep Scenes pinned and the zoom steady between presets
- show the scene tools under the tabs
- get a song ready with one press
- show the saved Wi-Fi and sign-in passwords

## Fixes

- keep the unavailable heading readable in the Night look
- use clearer words and states across the Rig and Gig Mode
- fit more presets on a phone and tell equal names apart
- offer Try again when the controller map cannot be read
- read the meters in browsers without AbortSignal.any
- keep the map readable on e-paper and small tablets
- keep block panels clear of open side tools
- say Off and percent for the Pitch controls
- stop the track even while another press is being sent

## Other changes

- drag the Scenes panel only as far as the header allows
- let the layout check know the Library filters move sideways
- fetch release tags before naming a build

# Oxidal 1.8.1

## Fixes

- end background loudness measuring when Oxidal stops
- match the factory wah scenes to their measured level

## Other changes

- expect the measured Beefy Blues wah level
- find the app's own stories in the pre-push check

# Oxidal 1.8.0

## Features

- add the Full voice and Bias
- make the factory wah scenes move
- open with the picking, rock in time and add a Vocal voice
- let effects add controls after their audio ports
- give each set list song its own tempo
- add Smooth chords and Keep tone to Transpose
- offer Smooth chords, Keep tone and Glide in the Pitch block
- steadier chords, kept tone and glide in the shared pitch engine
- load the whole Gapless Bank by default

## Fixes

- keep a preset's name when it gets a new version
- keep levels and path positions when an effect gains a control
- follow the practice speed of the song
- keep a tap switch's note with its preset
- ignore a single press of Tap
- let the health light show the last minute, not the whole session
- keep Perform's switches in place after a reload
- never show a scene's code in the set list
- keep the chord sheet's bottom row inside its dock
- use names instead of codes, and say when audio load is near its limit
- show the bank in Perform before the switches can move
- let a library save wait for a short read
- show the time an effect plays while it follows the tempo
- show whole preset names in the bank, and no false empty states
- keep stem splitting out of the way of the playing sound
- treat a saved preset as saved in every scene
- read library backups behind the playing sound

## Performance

- read the Library's lists once
- compress the app and its lists on the way to the browser

## Other changes

- wait for both sides of a path level
- check a dragged bank row by its saved order
- count only live rig workers after shutdown

# Oxidal 1.7.0

## Features

- download single presets, captures and IRs
- import dry guitars in DI and reamps
- save and load library backups in Maintenance
- download one capture or IR
- save and load library backups
- join another library without replacing entries
- make the note larger
- make Gig Mode readable from standing and add level, mute and EQ
- put the graph and bands first in the Venue EQ for Gig Mode
- choose a dry guitar beside Play
- play a dry guitar through the rig beside the backing track
- switch presets from the Gapless Bank reading
- find the input level of captures kept inside presets
- give assistants each capture's stored input level
- match the original drive of a single capture
- report the input level a capture was recorded at
- choose whether a knob changes one scene or all
- keep a changed control with its scene
- leave the live controls out of look unless asked
- put an exact name alone and drop weak matches in searches
- rename a preset within a session and undo it
- listen to each scene with its own recording
- accept the control names that the player sees
- save a preset under exactly the title given
- prepare a song without splitting it
- accept a dry guitar take from the player's computer
- let a program send songs and stems from the player's computer
- connect and install the skill for programs other than Claude Code and Codex
- install the skill for Claude Code and Codex from the device
- give every assistant the guide, with pages for songs, live use and comparisons

## Fixes

- keep the full Gig Mode view inside small phones
- accept chord sheets and recordings in development library backups
- save the session before a stop is confirmed
- show a section name once on phones
- count quick level steps from the new level
- ask before closing Venue EQ with an unsaved edit
- show the live rig again after the phone slept or lost Wi-Fi
- word the guitar trim beside original drive plainly
- give Zen mode an icon of its own
- put the bank's tools above its list
- keep switches inside their track on phones
- say which amp settings every scene shares
- load a set list song that is outside the bank
- name the recording that each sound really used
- turn off Edited and Saved when there is nothing to switch
- open a set entry once the player agrees to discard edits
- keep a turned knob with its scene when another is chosen
- wait inside listen and send each clip once
- save and listen in a session without asking twice
- ask for the certificate before the skill command
- use the title given with a song
- keep the preset name when the Rig opens again
- show an amp as off when its whole block is bypassed
- keep every quick move in the path mixer
- end on the last scene when several are tapped quickly
- save a copy right after an edit without a false warning
- keep the E-paper Perform page clear of the two-line header
- open another preset without asking after only a scene change
- explain a change that came too late and keep blind tests blind
- say why a preset could not be saved
- keep the rig playing while another amp or cabinet is swapped in
- turn an amp's own controls without holding up the audio
- show an amp switched off in its own panel as off on the chain
- show a copied preset's own name in songs, takes and the bank
- keep the rig playing while a capture is edited
- show Mute as on while a preset loads
- keep Mute on when a preset loads or Oxidal restarts
- refuse an option that a tool does not have and name the right one
- do not treat another scene as an unsaved edit
- save levels and recovery without holding up the next sound
- let a louder scene or preset play while Protect is on

## Performance

- list saved presets without rereading them all

## Documentation

- explain saving and loading a library backup

## Other changes

- happy new year 2027!
- wait for the last write before removing a test folder
- read every page of saved presets
- update ws and js-yaml for security fixes
- keep the interface level conversion private
- expect Save copy to refuse only another preset

# Oxidal 1.6.0

## Features

- load a bank without waiting for the level check
- show Gapless Bank progress and failures
- tell assistants how far the bank has loaded
- report how far the Gapless Bank has loaded
- name the preset that stops a bank load

# Oxidal 1.5.0

## Features

- log the time each rig takes to prepare

## Fixes

- keep a bank load going when its page closes
- draw Map and Tree with the same parts
- use one grouped panel for every Focus block
- leave room beside the rig for larger side labels
- keep the folded scene bar above the toolbars
- show the header backing cue as a quiet button
- start the active rig alone when its bank fails

## Performance

- look a plugin up by its URI
- load a preset without waiting for the disk
- describe installed plugins once per worker
- skip the fade wait while a rig is prepared

## Documentation

- say that pull requests are for collaborators only
- reword the invitation for commercial projects

# Oxidal 1.4.0

## Features

- arrange sections and follow timed scene morphs
- review recorded rehearsal changes and set readiness
- offer optional stem models alongside LV2 with source links
- preview revealed takes with synchronized backing
- compare reference sections and build portable rig recipes
- let players choose the next take and tempo
- reserve space for Pi updates and bulk media on new cards
- size vertical tool tabs with side labels
- display and switch the live output mode
- coach dry takes and resume bounded listening experiments
- check sets and review rehearsal events
- preview guitar arrangements and revision-checked timeline edits
- explore measured sounds and propose scene repairs
- compare three matched takes and keep sounds or scenes
- recover interrupted editing sessions and enforce client access
- edit the song timeline in the player
- play a dry recording through any preset from one simple form
- save a timeline of presets and stem levels with each song
- read any stretch of a track waveform
- change the sound at a set point in the backing track
- send the processed take as sound or as a picture
- return, draw and keep the processed take
- let AI programs listen to presets with a dry recording
- measure a saved preset with a dry guitar recording
- add Morph, saving live changes and the app's other controls
- add notes to a preset's map and scenes
- add AI assistants to Settings with keys and connection steps
- design the AI assistants page
- let AI programs reach /mcp with their own key
- answer AI programs at /mcp behind keys that the player controls
- add tools that let AI programs find, build, edit, measure and play presets

## Fixes

- box the mixed rig in offline measurements
- contain song timeline scrolling in narrow previews
- start the reply writer after bank preparation
- track bank preparation progress during rig startup
- resolve the native library beside the installed daemon
- keep analysis tails within queued preview budgets
- recover timeline edits and keep playback moving after missed cues
- keep Pause working while the timeline changes the sound
- keep a take only with Create access
- wait for a scene change to finish before Morph
- keep the newest sound and its songs when a playing preset is saved again
- find the player's own presets by name and leave out archived ones
- keep a preset's backing track and chord sheet when it is saved again
- give Wi-Fi a local IPv6 address so Macs find oxidal.local at once

## Performance

- start unprepared presets outside the saved bank alone
- avoid redundant device requests during preset recall
- stop reading every preset and effect again at each switch

## Documentation

- explain the new rehearsal and audition options

## Other changes

- compile the test server before Playwright starts
- remove unnecessary mutability from playback helper
- remove redundant AudioPhase clone
- check layouts at three sizes before every push
- run layout and PC rig checks weekly and stop waiting for the Mac

# Oxidal 1.3.0

## Features

- draw split paths side by side in the phone Tree
- show the preset and scene in one card on upright phones
- give every block panel the same header and steady layout
- give every block the same card and picture
- show what is on the rig and order the side readings
- list the tools first and move switches to Rig preferences
- show full names and states in the scene editor
- put scenes first and give Morph its own card
- simplify the player, its waveform and stem mixing
- show the version, author and licence beside the logo
- serve smaller tone photos for the Rig map
- list the capture blocks inside a saved rig
- show the release a development build contains
- add global guitar transpose to Rig and Perform
- share Rust Pitch across LV2 blocks and global guitar transpose

## Fixes

- keep the TONE3000 logo box in proportion on block cards
- keep the Notes button clear of the phone preset card
- line up panel titles with Close
- keep resting dock contents readable
- say when presets are loading and count NAM chains
- fit the chain to the measured screen on opening
- line up the drag handle in the block hover bar

## Other changes

- keep a missing Mac runner from holding up releases
- drag the canvas from the gap below the block panel
- update the Rig and device page layout checks
- set the version of the shared pitch crate

# Oxidal 1.2.0

## Features

- open routing and path levels inside the block panel
- offer full screen beside keep awake
- use large bank pads and segmented level meters
- edit scene notes and restore factory cues in Gig Mode
- switch, move or delete a block from its hover bar
- store personal scene notes separately from rig audio
- show main effect settings as knobs in the block panel
- share keep-awake controls across Rig and Gig Mode
- show hotspot reconnect steps in Gig Mode
- connect Gig Mode to live scenes, presets and monitoring
- select ready Library rigs with the Focus picker
- prepare a whole bank with one extra saved rig
- preview the Stage 32 bank and eight-page MIDI layout
- play four built-in starter rigs without interrupting a live session
- refine Beefy Blues and Blue Hammer for half-step tuning
- add the Oxidal low and high cut LV2 effect
- add device controls for Cortex-A76 and per-rig processing

## Fixes

- keep room for the preset name on very narrow phones
- build the prepared MIDI check only with the amp engine
- keep capture knobs in view beside a long model list
- hide side panels while Gig Mode is open
- keep Undo for a removed block until its sound has loaded
- show live path levels on the map
- keep a moved block in view on the map
- show the preset name in place of the full logo on phones
- keep the closed panel buttons above the bottom toolbars
- fit the bottom toolbar on very narrow phones
- enlarge Gig Mode scene names and controller hints
- restore the last confirmed scene with the prepared bank
- keep the block panel in place when a side panel opens
- arm Auto Scene after a fresh rig selection
- keep the hotspot available for returning clients
- read public Wi-Fi settings through the device service
- preserve the prepared bank and controller roles across direct recalls
- show one reconnect notice on the rig canvas

## Performance

- run direct stereo cabinets with their parallel amp lanes
- allow optional CPU placement for live bank threads
- isolate Pitch delay from direct rigs in gapless banks
- release the render lock between bank status batches
- spread cabinet impulse processing across small audio blocks
- trace device deadline misses outside the render thread
- group independent amp paths after their input filters
- reuse unchanged bank comparisons and tempo settings
- identify the slowest processors in late rig renders
- release the rig lock for MIDI validation and pace owner work
- keep silent scene sends constant for idle amps
- avoid busy waits during overlapping NAM processing
- schedule overlapping rig tails around preset switches

## Documentation

- diagram gapless recall and latency alignment
- explain bank status reads and callback timings

## Other changes

- expect the floating panel to stay put beside a dock
- play the ten-scene show from Gig Mode
- add the Oxidal Filter to the effect list
- measure keep-awake choices by the row that is touched
- compare block knobs with wide bars
- keep the stand-in tuner on until it is switched off
- delete blocks from the panel in the layout check
- ignore shapes an icon already clips in the layout check
- offer number fields for Morph MIDI channel and program
- add scene pads and a tuning button to Stage
- list tools first and keep click level in the metronome
- join backing tracks, stems and practice in one screen
- preload Base UI before the first stories run
- add segmented level meters beside the rig
- simplify Routing and keep the moved block in view
- show block settings as knobs with matching pictures
- add audiocn controls for Storybook
- show move, on/off and delete on block hover
- load heavy screens before their tests start
- respect Cargo job limits in local Pi builds
- share the Focus preset picker with Gig Mode
- show playing cues and Focus meters in Gig Mode
- preview Gig Mode across displays and controller states

# Oxidal 1.1.1

## Fixes

- list where the source of each system package is
- include the licence text of every dependency
- install the account lookup that effect packs need

## Other changes

- allow a busy machine a moment to end rig workers

# Oxidal 1.1.0

## Features

- publish the Pi and PC images with each release
- ask for the country before Wi-Fi
- change the wireless country without restarting the hotspot
- build small Oxidal OS images for the Pi 5 and PCs
- guide first setup on one screen
- download stem-splitting models from the device
- install effect packs on ordinary Linux systems
- show the source commit of each build

## Fixes

- update es-toolkit for a security advisory
- keep the setup stories passing their layout and access checks
- show a combobox's choice as a value with one focus outline
- name the ringing rig when the bank must wait
- keep long echoes when leaving a sleeping scene
- keep long echoes when switching rigs
- end outgoing tails that rest on a constant offset

## Documentation

- make the install steps ready to paste
- add an install guide and first setup screenshots

## Other changes

- check changed stories and their layout before each push
- build the rig worker for every native check
- release every push to main with complete notes
- build and start the Oxidal OS images for testers
- replace the certificate as a renewal does
- publish tested builds from main when turned on
- package Oxidal OS device settings
- package phone access with sign-in
- package Oxidal for Debian and Ubuntu
- build complete Linux bundles for both processors in Rust
- remove the unused factory sound loader

# Oxidal 1.0.0

Oxidal is an open-source guitar and bass amp modeler and multi-effects processor for Linux. Plug into a USB audio interface and control the rig from a phone, tablet or computer. Audio and MIDI run on the device. Once your sounds are installed, you can close the browser and play offline.

## Gapless switching

| On stage             | What changes                                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Change scenes**    | Switch from rhythm to lead within one rig. Paths, levels and pedal settings change while the audio stream keeps running.                        |
| **Change rigs**      | Crossfade to a different amp, cabinet and effects chain. Choose a **Ready** rig in Edit or Perform, or recall it from a MIDI controller.        |
| **Let a chord ring** | Set rig spillover to **Preserve** for delay and reverb tails, or **Cut** to end the outgoing sound with the crossfade. Long tails use more DSP. |
| **Blend two scenes** | Start the next scene while the previous one fades over 0.5–10 seconds. Oxidal remembers the blend time for each preset.                         |

**Gapless Bank has no fixed limit on the number of entries.** Drag rigs into set order, pin the ones to prepare first and choose a starting scene and fade for each. Available memory determines how many rigs can stay loaded. By default, Oxidal requests up to four more alongside the playing rig.

Prepare the bank before playing. Preparation briefly stops audio. Switching between prepared rigs keeps the stream running. Loading an unprepared rig can interrupt playback. A sleeping scene path takes time to wake.

## Hybrid rigs

- **TONE3000 and LV2** — Combine compatible `.t3kpreset` files, Neural Amp Modeler (NAM) captures, cabinet impulse responses and LV2 effects in one rig. At 48 kHz, compatible presets with separate amp and cabinet stages also accept effects between those stages.
- **Parallel paths** — Import multiple presets as separate scenes or blend them in parallel. Set the level, bypass state and pedal controls for each scene.

### Example of a two-amp rig

| Path          | Signal chain                                                 |
| ------------- | ------------------------------------------------------------ |
| Clean         | LV2 compressor → clean TONE3000 amp capture → cabinet        |
| Driven        | Oxidal Fuzz → driven TONE3000 amp capture → LV2 EQ → cabinet |
| Shared output | Mix both paths → Oxidal Echo → Oxidal Bloom                  |

## Rig editor and preset library

- **Focus canvas** — Pin Scenes beside a pedal’s controls, fold tools into labelled tabs or hide them with Zen mode. The input and output meters stay in place. Edit a rig with audio stopped if it exceeds the device’s processing capacity.
- **Pedal settings** — Shared blocks show the active scene’s values with parameter labels. An underline in the scene colour identifies values that change between scenes.
- **Loaded presets** — See the playing rig and alternatives in bank order. Numbers match the slots beside the meters. Rigs loaded outside the bank appear last. **Open Gapless Bank** takes you straight to the list.
- **Compare scenes** — Check path levels, control values and bypass changes between two scenes while the current scene keeps playing.
- **Morph** — Move between two scenes’ path levels and continuous LV2 controls without an expression pedal. In **Freeze** mode, tap once to move, again to hold and a third time to reverse.
- **Rig health** — Open the status dot beside Mute to check the running rig. The side readings show the preset source, bank position, active scene, processing settings, buffer, levels and xruns.
- **Load estimate** — Check the estimated processing cost of each path before playback. Capacity depends on the models, effects, buffer size and hardware. There is no fixed number of slots.
- **Preset versions** — Save named versions and restore earlier settings. Editing an imported preset leaves the original file intact.
- **TONE3000 catalogue** — Connect an account to search for captures and audition them through the current rig with **Try through my rig**.
- **Factory collection** — The Library lists 331 factory rigs, including 291 with scenes. All-Night Atlas, for example, uses ten amp captures across eight paths. Each rig lists any third-party captures or effect packs that require a separate download.

## NAM settings and performance checks

New captures default to **A2 Full, 8× oversampling and multi-core processing**. Open **Processing** or **Buffer** in the rig view to try different settings.

- **Rig overrides** — Try Lite at 2× across a large rig and keep a favourite amp at Full. Individual A2 choices take priority where supported. Blocks in a single TONE3000 preset share its oversampling rate.
- **Test this rig** — In **Rig performance → Optimise**, check the saved scenes at the current buffer size. If needed, Oxidal tests lower oversampling and then Lite while respecting locked choices. Preview a suggestion before applying it.
- **Test bank** — Check neighbouring switches in both directions. See which scene or transition ran late, how much processing time it used and how loud its output was.

Run these checks between songs. They use a separate worker that shares the device’s CPU. They leave live settings alone. Change the actual buffer in **Audio settings** for the whole session.

## Oxidal pedals

All ten pedals support mono and stereo. Each can run before an amp, on a parallel path or after the paths merge.

| Pedal       | Function                                                                                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pitch**   | Shifts up or down by up to two octaves. Blends dry and shifted signals and reports latency for parallel path alignment.                                                         |
| **Bloom**   | Eight reverb modes including Room, Hall, Plate, Spring, Cloud, Bloom, Shimmer and Nonlinear. Shimmer adds a rising octave or fifth.                                             |
| **Echo**    | Eight delay modes with up to four seconds of delay, tempo sync and hold. Modes include tape, reverse, ducking and stereo ping-pong.                                             |
| **Motion**  | Chorus, flanger, phaser, vibe, rotary, tremolo, harmonic tremolo, vibrato and ring modulation.                                                                                  |
| **Moment**  | Captures the last phrase for looping, reverse playback, stretching and overdubbing. Scenes can recall the phrase while the pedal remains loaded. The loop stays in memory only. |
| **Hold**    | Freezes a note or chord as a drone while the live input continues.                                                                                                              |
| **Sustain** | Maintains a note or chord until the next attack or mute. Harmonic mode sustains an overtone.                                                                                    |
| **Swell**   | Fades in each note automatically to soften the pick attack.                                                                                                                     |
| **Fuzz**    | Controls drive, tone, level and the blend of clean and distorted signals.                                                                                                       |
| **Wah**     | Sweeps a resonant filter or recalls a fixed position per scene.                                                                                                                 |

## LV2 effect packs

The ARM64 bundle includes the **LittleFly** overdrive. Ten optional LV2 packs are available under **Settings → Effects**.

| Optional pack    | Plugins passing the audio check | Optional pack    | Plugins passing the audio check |
| ---------------- | ------------------------------: | ---------------- | ------------------------------: |
| Guitarix         |                              70 | Dragonfly Reverb |                               4 |
| Calf Studio Gear |                              37 | Invada Studio    |                              14 |
| x42              |                              44 | MDA LV2          |                              31 |
| SWH              |                              78 | FOMP             |                               4 |
| ZamAudio         |                              12 | DISTRHO Ports    |                               9 |

**303 plugins** across these packs produced finite, non-silent output in automated tests. The count excludes the built-in pedals and LittleFly. Individual plugins still need to work with your rig’s channel layout. See the [LV2 catalogue](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/lv2-plugins.md) and [test results](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/lv2.md).

## Practice and recording

- **Oxidal Splitter** — The ARM64 bundle includes the runner and ONNX Runtime. Four- and six-stem separation requires [compatible model files](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/media.md#splitter-runtime) licensed for your use. Model weights are excluded. Importing existing stems works without them. Mute, solo and adjust individual levels during playback. Save multiple mixes per song and export individual stems as WAV files.
- **Backing tracks** — Seek on the waveform, set A/B loops and adjust speed from 0.5× to 1.5× without changing pitch. Detect tempo, correct the downbeat and set the click level independently. MIDI controls include pause, track selection and ten-second jumps.
- **Songbook** — Import ChordPro, Markdown or plain text. Display scrolling chord sheets beside the rig and link them to set list entries. Insert sections and jump to individual verses or repeated choruses.
- **Section cues** — Save timestamps and A–B loops with a linked backing track. See the current and next sections in Focus and Perform. Cue a section or loop a passage without switching the rig. Scene names are reminders.
- **DI recording and reamping** — Record the dry instrument while monitoring the full rig. Replay the same take through different presets or scenes. Reamps exclude the backing track and can include up to ten seconds of delay and reverb tails.

### Metronome

| Setting       | Options                                                                      |
| ------------- | ---------------------------------------------------------------------------- |
| Tempo         | 40–240 BPM or tap tempo. Echo, Motion and Moment can follow the same tempo.  |
| Meter         | 1–16 beats per bar in quarter or eighth notes, with individual beat accents. |
| Subdivision   | Eighths, triplets or sixteenths, with adjustable swing.                      |
| Click         | Beep, wood, hi-hat or rim. Left, right, both channels or visual only.        |
| Count-in      | One or two bars before a backing track.                                      |
| Gap click     | Alternates audible and silent bars for timing practice.                      |
| Speed trainer | Increases the tempo at set intervals up to a target BPM.                     |

## Tuner and soundcheck

- **Strobe tuner** — Reads the raw input before the gate and pedals, from a five-string bass’s low B to 1.6 kHz. The reference pitch is adjustable from 430 to 450 Hz. Opening the tuner mutes the output. Closing it restores the previous state. The tuner can use the saved interface settings with playback stopped.
- **Guitar profiles** — Store input trim and gate settings per instrument. **Measure strum** sets the trim from the input level.
- **Rig level** — Factory sounds include reference measurements. Importing a TONE3000 preset or saving a personal rig queues a reading without changing your volume.
- **Even out** — Match a saved rig and its scenes to **−25 LUFS** on the reference phrase. The correction follows the effects chain, preserving amp drive. Gapless Bank checks levels by default when you prepare it. Manual boosts still apply.
- **Venue EQ** — Adjusts the main outputs for the room without changing presets or recordings.

## Stage and MIDI

- **Set lists** — Each entry can recall its own opening scene, backing track, stem mix and chord sheet, even when the same preset appears more than once.
- **Perform** — Large pads control scenes, presets and switches. **Protect** blocks edits while keeping performance controls available.
- **MIDI** — Map footswitches to rig recalls, scene changes, tap tempo, the tuner and a temporary 3 dB boost. **Manual** keeps rig and scene assignments separate.
- **Auto Scene** — With four switches, choose a rig and then use the same switches for its scenes. Press the selected scene switch again to return to rigs while the scene keeps playing. A rig without scenes leaves the switches on rig selection. The prompt beside Scenes shows which switch returns you to rigs.

On the original **M-Vave Chocolate**, four rigs with four scenes each put 16 sounds on one page. For example, press **D** for Blue Hammer, **C** for Brutal, **C** again to return to rigs and **A** for Beefy Blues. The [MIDI guide](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/midi.md) also covers MIDI Captain and other controllers.

## Operating system and hardware

| Platform                      | Status                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| Raspberry Pi 5, ARM64         | Tested with 8 GB RAM, a 32 GB microSD card and a Hotone Jogg USB interface at 48 kHz. |
| Linux x86-64                  | Preview of the host and web interface. The audio engine is absent from this build.    |
| Phones, tablets and computers | Browser control over the local network. E-paper mode disables canvas animations.      |

- **Operating system** — 64-bit Raspberry Pi OS Lite, based on Debian 13. The Pi runs without a monitor, keyboard or mouse.
- **Setup** — Connect over Ethernet or the Pi’s Wi-Fi hotspot and open `https://oxidal.local`. Select the audio interface, check levels and choose a startup preset.
- **Installation** — The ARM64 download contains the application files. The image builder combines them with Raspberry Pi OS Lite to create a bootable SD card image. Keep the generated passwords and device certificate in a private setup folder.

## Raspberry Pi 5 performance

We tested a Pi 5 with 8 GB of RAM and a Hotone Jogg at 48 kHz. **A 64-frame buffer gives the processor 1.33 ms per period.** Guitar-to-speaker latency also includes USB, conversion and any delay in the rig.

A late block exceeds its processing time. An xrun means the audio buffer ran dry or overflowed. Extra periods can absorb some late blocks. The four-rig test used four periods.

| Test                                        |            Buffer | Result                                                                                                                                 |
| ------------------------------------------- | ----------------: | -------------------------------------------------------------------------------------------------------------------------------------- |
| Four-rig Gapless Bank with scenes and Morph |         64 frames | 120 rig recalls, 160 scene changes and 440 Morph commands in 367 seconds. No late blocks or xruns on the repeat with a guitar phrase.  |
| Parallel NAM paths at Lite 2×               |         64 frames | Five different captures across 14 paths. Two 61-second runs with no late blocks or xruns. At 15 paths, three blocks ran late.          |
| Five complete TONE3000 presets at Lite 2×   |         64 frames | 11 NAM blocks and three impulse responses playing together for 61 seconds. No late blocks or xruns. A sixth preset caused late blocks. |
| Effects after one NAM capture               | 64 and 128 frames | 32 stereo effects in series ran cleanly at both settings.                                                                              |
| Prepared rigs                               |        256 frames | 15 lightweight NAM instances across 14 loaded rigs. 39 switches in 45 seconds without late blocks or xruns.                            |
| Rig spillover                               |        256 frames | 36 recalls with Preserve and 36 with Cut. No late blocks or xruns.                                                                     |

**Choosing a buffer.** Start at 128 frames for a mixed bank and try 64 in rehearsal. An earlier 64-frame run had five xruns. The updated worker completed the same sequence at both 64 and 128 frames without xruns. The Jogg accepted 48 frames and rejected 16 and 32 at 48 kHz.

**A2 captures at 96 frames.** With three periods, five Full captures ran cleanly in three of three trials. Seven Lite captures ran cleanly in two of three. With effects, start with three Full or four Lite captures.

**Factory coverage.** We tested 138 installed rig versions with 655 saved scenes. Including retries, 129 versions completed a short run at 64 frames without xruns. Of those, 75 also had no late blocks. The other nine completed at 256 frames.

**Playing one path at a time.** In a nine-preset rig with 30 model blocks, letting eight unused paths sleep reduced median processing time from 90% to 18% of the buffer at 256 frames. A sleeping path took 120–220 ms to become audible. Keep paths awake when you need an immediate change.

The nine TONE3000 factory presets from plugin v0.0.14 served as test references. Download them separately. Their original levels vary, and Oxidal measures each one individually.

## Documentation

- [Hybrid rigs and scenes](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/mixed-engine.md) · [Morph with a footswitch](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/morph.md) · [Pedal guides](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/native-effects.md)
- [Practice and recording](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/media.md) · [Audio, levels and tuning](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/audio.md)
- [Build a Pi image](https://github.com/oxidalhq/oxidal/blob/v1.0.0/os/README.md#build-the-raspberry-pi-image) · [First-time setup](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/setup.md)
- [NAM settings and buffer tests](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/performance.md) · [Rig capacity measurements](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/capacity.md)
