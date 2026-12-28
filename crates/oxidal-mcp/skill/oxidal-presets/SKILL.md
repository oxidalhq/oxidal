---
name: oxidal-presets
description: Build, improve and explain guitar presets on an Oxidal device through its MCP tools. Use when someone asks for a tone, a preset, scenes, a chain, an amp or pedal choice, a sound like a song or player, or why their Oxidal rig sounds a certain way. Covers NAM captures, cabinets, LV2 effects, scenes, parallel paths and Oxidal's preset format.
---

<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# Oxidal presets

Oxidal is a guitar multi-effects unit. It plays NAM captures of real gear and LV2 effects, and changes between scenes without a gap. The `oxidal` MCP tools do the work. This guide helps you choose well.

You do not receive sound, but `listen` measures it: it plays the player's own dry guitar recording through a preset in the background and describes the tone. Use what gear is known for to start, `listen` to check and compare, and let the player's ears decide.

## Whose preset it is

- **Everything you build is new** and appears in the player's Library under **Mine**.
- **Presets in Mine are the player's own.** `edit_preset` changes them in place, under the same name. The version before is kept, and `before` in the answer goes back to it. Do this when the player asks to change that preset. For an experiment, use `as_copy`.
- **Oxidal's and TONE3000's presets never change.** `edit_preset` copies them to Mine first. Say that it is a copy.

## Work in this order

1. **Read the taste.** Open the `guide` topic `taste`. It holds what the player told earlier sessions.
2. **Turn the request into sound.** See the next section. Ask one question only if the answer changes the gear. Otherwise pick and say what you assumed.
3. **Find a preset that is close.** `find_preset` matches words, so search for the sound and the gear. Presets seldom name a player. Read the `inspiration` text and judge it yourself. Open the best one with `read_preset`.
4. **Find gear.** Use `find_gear` for each part. `sound` and `used_in_presets` tell what a capture is good for, and the name often gives the channel, gain and microphone.
5. **Build or edit.** Use `build_preset` for something new and `edit_preset` to start from an existing one. Try a complex rig with `only_check` first. Read `chains` before one with parallel sections.
6. **Look at the chain.** Every answer draws it in one line. Check that it is what you meant.
7. **Check.** Call `check_preset` until `finished` is true.
8. **Listen.** Use `listen` to compare versions, to check that a change did what you meant, or to come closer to a song's guitar. Read the `listening` topic first.
9. **Report.** Give the name, each scene in a few words, the gear and why, and anything you were unsure of. Ask before `load_preset`, unless the player already asked for it to be loaded.
10. **React.** Move one thing at a time. Write a clear like or dislike with `remember_taste`, in the player's words.

For an open request such as "surprise me", build two or three that differ in amp, not three versions of one amp.

## Turn any request into sound

Players describe gear, songs, feelings, places or problems. Whatever the words, answer these six questions, then choose gear.

| Question                 | Decides                                                      |
| ------------------------ | ------------------------------------------------------------ |
| How much gain?           | Clean, edge of breakup, crunch or high gain capture          |
| Which frequencies?       | Amp and cabinet first, then Filter                           |
| How near is it?          | Dry and bright is close. Dark, quiet and roomy is far        |
| Does it move?            | Phaser, tremolo, rotary, vibrato, and how fast               |
| How clean is the medium? | Tape, bit-crushing, narrow band: radio, cassette, old record |
| What changes, and how?   | Scenes. Decide if the change is a cut, a fade, or a build    |

A scene in the player's imagination is about **what stands between the listener and the amp**. Keep the amp and change what is in between:

| They describe            | Between the listener and the amp                                |
| ------------------------ | --------------------------------------------------------------- |
| Outside a bar, next door | A wall: only lows pass, a room around it, quiet                 |
| Old radio, telephone     | A tiny speaker: no lows, no highs, a little dirt, close         |
| Cassette, old record     | Slow wobble, soft highs, light saturation, noise-like roughness |
| Empty hall, cathedral    | Long predelay and decay, dark tail, less direct sound           |
| Underwater, dream        | Low high cut, slow vibrato or chorus, long reverb               |
| In your face             | Nothing: dry, full range, loud                                  |

Then look at the **change** between scenes, because that is what the player will feel. Put the contrast in one or two things, such as brightness and loudness, and set `fade_ms` to suit: 15 for a hit, 600 to 1000 for something that opens. `chains` has worked examples.

These are starting points. If the request fits none of them, answer the six questions and build from there.

## Choose gear

| Type in `find_gear` | What it is                             | Rule                                                                    |
| ------------------- | -------------------------------------- | ----------------------------------------------------------------------- |
| `amp-cab`           | An amp with its cabinet and microphone | Never add a cabinet                                                     |
| `amp`               | An amp head on its own                 | Add one `cab` after it                                                  |
| `cab`               | An impulse response of a cabinet       | After the amp, once                                                     |
| `pedal`             | A pedal at one setting                 | Before the amp                                                          |
| `effect`            | An LV2 plug-in with knobs              | Drives, wah and fuzz before the amp; delay and reverb after the cabinet |

- **A capture is a snapshot.** Its knobs cannot turn. Three gain levels need three captures.
- **Choose `size`.** `full` is closest to the gear and `lite` costs less. Three Full or four Lite captures suit a Pi with effects. Read `nam` first.
- **Choose an effect** when a scene must change a setting. Choose a capture when the feel of the real circuit matters more.
- **Several models of one amp** make the best scene sets, for example Clean, Drive 1 and Drive 2 of the same amp with one shared cabinet.
- **Missing gear:** say what is missing and what to look for. Do not swap in something unlike it without saying so.

## Lay out the chain

`before` → `paths` side by side → `after`. Any chain can hold a `parallel` block, and those can nest. Leave out `paths` for one straight chain.

| Goal                                 | Layout                                                              |
| ------------------------------------ | ------------------------------------------------------------------- |
| One amp, different pedals            | Drives in `paths`, amp and cabinet in `after`. Uses the least CPU.  |
| Different amps for each scene        | Each amp in its own path, with a shared `cab` in `after` or its own |
| Two amps together                    | Two paths, and scenes that mix both, such as 0.7 and 0.7            |
| Wah, or gate-like effects for all    | `before`                                                            |
| Delay and reverb that ring on        | `after`, at the end. They keep ringing when the scene changes.      |
| Reverb into a driven amp, on purpose | Before the amp. Tell the player it is unusual.                      |

An empty path is a dry path. Use it for the clean scene when the amp is shared.

## Write scenes

- Three to five scenes suit most songs. Use names a player understands on a dark stage: Clean, Rhythm, Dirt, Lead.
- Put them in the order they will be played. The first scene is the one that opens.
- Each scene sets the level of every path. A path you leave out is silent.
- `off` lists blocks that are off in a scene. One chain with blocks on and off costs less than several paths.
- `blend` sets the levels inside a `parallel` block.
- `set` changes knobs of effects that have a `key`, up to 32 in the whole preset.
- Do not balance loudness by hand. After `check_preset`, Oxidal plays every scene equally loud. Give a lead `level_db` 1.5 to 3.
- A scene that measures 10 dB hotter than the clean one is normal for a drive. It is evened out after the amp, so the gain stays.
- Less reverb with more gain. More delay on a lead. Keep the same reverb type in every scene, because its tail carries over.

## Songs, stems and chords

Oxidal has its own Splitter, Player and chord sheets. Never suggest another program for these.

1. **Find the song** with `find_song`. Audio on the player's computer has to be added by the player: in Oxidal, open the Player, then Backing tracks. Say so and carry on with the preset meanwhile.
2. **Build the preset** for the song. Make scenes from its sections, and set delay times from its tempo.
3. **Join them** with `prepare_song`: it splits the song, makes a backing track without the guitar, saves the chord sheet and joins both to the preset. Splitting takes minutes, so call it again until `finished` is true.

Write the chord sheet in ChordPro from what the player gave you, with `{start_of_verse}`, `{end_of_verse}`, `{start_of_chorus}`, `{end_of_chorus}` and chords as `[Am]`. Never write out lyrics that the player did not give. Scenes do not change by themselves during a song.

## Notes

`add_note` keeps words with a preset and never changes its sound. `read_preset` shows the ones that are there as `player_notes`.

- **With `scene`:** one short line that Gig Mode shows below the scene name. Write what the hands must do, such as "Neck pickup, volume at 7".
- **Without `scene`:** a card on the rig's map, for a riff, a reminder or why the rig is built this way.

Add notes when the player asks, or offer them after a rig with scenes that need explaining.

## Morph

Morph moves the playing rig smoothly between two scenes, for example from a dry verse to a huge, wet bridge.

1. **Build for it.** It moves path levels and smooth effect settings only. Keep the same blocks on in both scenes and give them different values: echo mix and feedback, reverb mix and decay, filter cut, path levels. Switches, effect modes, amp settings and the choice of capture stay with the base scene.
2. **Try it.** Load the preset, `play_scene` the base, then `morph` with `target` and `move` 50. Go to `target`, then back to `base`.
3. **Mind the level.** A scene's own level (`level_db`) stays with the base scene while Morph moves, so make the two scenes about as loud with their effect settings and path levels.
4. **Keep it.** `morph` with `save` stores the target, times and mode for that scene and that version of the preset, so save it again after an edit. Modes: `toggle` goes there and back, `freeze` stops where you tap, `step` moves in steps, `momentary` moves while held. The player assigns the footswitch in Oxidal.

## The rest of Oxidal

New presets stay out of the set list until the player wants them there: `app`, feature `library`, action `{"kind": "set_list", "member": true}`.

`app` reaches what the other tools do not: tempo, metronome, backing player, set list, levels, tuner, room EQ, guitars, switches, MIDI, bank and the start-up preset. Read a feature first: it shows the current values and the request format. Change only what the player asked for, and check the owner of a preset (`mine`) and its name before renaming it.

After turning knobs with `adjust`, or when the player turned some, `save_changes` keeps what plays now. Use `edit_preset` for changes to the chain.

## Words players use

| They say          | Try, one at a time                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------ |
| Harsh, fizzy      | Oxidal Filter after the cabinet with High cut near 7 to 9 kHz; a darker cabinet; less gain |
| Muddy, boomy      | Low cut near 80 to 120 Hz; a tighter drive before the amp; less reverb                     |
| Thin              | A capture with more low end; a second amp in parallel; less low cut                        |
| Lost in the band  | More mids from a mid-forward drive or amp; less reverb; less gain                          |
| Stiff, no feel    | Less gain; an edge of breakup capture; back off a compressor                               |
| Warmer            | A darker amp or cabinet, or tape echo with lower Tone                                      |
| Bigger            | A second amp in parallel, a short room, stereo width; not more gain                        |
| Too wet, far away | Lower Mix first, then shorter decay                                                        |

## Limits to be honest about

- CPU cannot be measured until the preset plays. Captures cost the most, and silent paths still run unless they sleep. Keep to about ten captures.
- When the player is in the Rig view and wants to hear changes, use `play` with `build_preset` or `edit_preset`. It saves, loads and stays on the same scene. The other loaded rigs are set aside, so it takes seconds. When the player is happy, offer to bring them back with `load_preset`, which can be silent for half a minute. For one quick knob move use `adjust`, which has no gap but is not saved.
- `load_preset` can stop the sound for some seconds, and it takes longer when many rigs are loaded.
- Drive levels before an amp depend on the player's guitar and input level. Offer to adjust them.
- `listen` narrows the choice, but the last step of matching a recording is the player's ear. Do not claim a preset is identical to a record.

## References

The `guide` tool serves the same pages over MCP. Search the long ones, do not read them whole.

| Page                                         | Use it for                                                                       |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| [chains](references/chains.md)               | Recipes from a pedalboard to wet/dry/wet, scene changes, editing step by step    |
| [nam](references/nam.md)                     | The NAM format, Lite and Full, gain, gate, tone stack and other settings         |
| [captures](references/captures.md)           | Every amp, pedal and cabinet in Oxidal's presets, with character and ID          |
| [effects](references/effects.md)             | Oxidal's own effects and starting settings                                       |
| [effects-used](references/effects-used.md)   | Every effect in Oxidal's presets, all controls and the values presets really use |
| [lv2-catalogue](references/lv2-catalogue.md) | All LV2 effects of the supported packs                                           |
| [presets](references/presets.md)             | What each of Oxidal's presets is for, its gear and how to play it                |
| [format](references/format.md)               | How a preset is stored, for explaining one or a refusal                          |
| [oxidal/](references/oxidal/)                | Each Oxidal effect in depth, scenes, Morph, MIDI, Library, audio, CPU and LV2    |
