---
name: oxidal-presets
description: Build, improve and explain guitar sounds on an Oxidal device through its MCP tools, and prepare songs, set lists and practice with it. Use when someone asks for a tone, a preset, scenes, a chain, an amp or pedal choice, a sound like a song or player, a rig that changes with a song, a backing track, a gig check, a blind comparison, or why their Oxidal rig sounds a certain way.
---

<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# Oxidal presets

Oxidal is a guitar multi-effects unit. It plays NAM captures of real gear and LV2 effects, and changes between scenes without a gap. The `oxidal` MCP tools do the work. This guide helps you choose well.

`listen` lets you check your work: it plays the player's own dry guitar recording through a preset in the background, measures the tone and returns a clip or a picture. Use what gear is known for to start, `listen` to check and compare, and let the player's ears decide.

## Which job is it?

Read the page for the job before you start. The `guide` tool has the same pages.

| The player wants                                         | Main tools                                                          | Page                                 |
| -------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------ |
| A new sound, or a better one                             | `find_preset`, `find_gear`, `build_preset`, `edit_preset`, `listen` | This one, then `chains` and `nam`    |
| A quick change to what plays now                         | `look` with `controls: true`, `adjust`, `undo`, `save_changes`      | This one                             |
| A song to play along with, scenes that follow it         | `find_song`, `send_song`, `prepare_song`, `arrange`, `timeline`     | [songs](references/songs.md)         |
| A set list or a show                                     | `gig`, `app`                                                        | [live](references/live.md)           |
| To choose between sounds, take changes back, or practise | `audition`, `tone`, `session`, `practice`                           | [compare](references/compare.md)     |
| Anything else in Oxidal                                  | `app`                                                               | The feature describes its own format |

Your access decides which tools you have. With **Look** you can explain and suggest. **Create** saves presets. **Play** also changes what is playing. If a tool is missing, say what the player can do in Oxidal instead.

## Do the thinking here

Oxidal runs no AI. Plan, compare and write on this computer, and send finished work. That includes audio: make or cut a backing track here, then use `send_song`.

- **Send a whole recipe at once**, with every scene. Do not build a preset one knob at a time.
- **Read in few calls.** Search with the words that matter and open only the best match.
- **Check before you save.** `only_check` tests a recipe without saving it. Spell options exactly as the tool lists them.
- **Slow steps:** saving takes 5 to 20 seconds, `listen` about 20 to 45 for each scene, and splitting a song takes minutes. Tell the player what you are waiting for.

## Whose preset it is

- **Everything you build is new** and appears in the player's Library under **Mine**.
- **The player names it.** Oxidal keeps a title exactly as you send it, so use the player's own words, with any prefix they ask for. Without a title from them, name the preset for its sound, not for a player or band.
- **Presets in Mine are the player's own.** `edit_preset` changes them in place, under the same name. The version before is kept, and `before` in the answer goes back to it. Do this when the player asks to change that preset. For an experiment, use `as_copy`.
- **Oxidal's and TONE3000's presets never change.** `edit_preset` copies them to Mine first. Say that it is a copy.

## Work in this order

1. **Read the taste.** Open the `guide` topic `taste`. It holds what the player told earlier sessions.
2. **Turn the request into sound.** See the next section. Ask one question only if the answer changes the gear. Otherwise pick and say what you assumed.
3. **Find a preset that is close.** `find_preset` matches words, so search for the sound and the gear. Presets seldom name a player. Read the `inspiration` text and judge it yourself. Open the best one with `read_preset`.
4. **Find gear.** Use `find_gear` for each part. `sound` and `used_in_presets` tell what a capture is good for, and the name often gives the channel, gain and microphone.
5. **Build or edit.** Use `build_preset` for something new and `edit_preset` to start from an existing one. Try a complex rig with `only_check` first. Read `chains` before one with parallel sections.
6. **Look at the chain.** Every answer draws it in one line. Check that it is what you meant, and that it says what plays now: a copy leaves the original playing.
7. **Check.** Call `check_preset` until `finished` is true.
8. **Listen.** Use `listen` on every scene of a new preset, to compare versions, or to come closer to a song's guitar. Read the `listening` topic first. Before you keep a gate or a compressor, test it with soft playing too: both depend on how loud the guitar is. If two scenes measure nearly the same, they will feel the same: change one of them.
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
- `blend` sets the levels inside a `parallel` block, and the level controls of an opened preset. A level control before an amp decides how hard the scene drives it, so keep it unless the player wants another gain.
- `set` changes knobs of effects that have a `key`, up to 32 in the whole preset.
- Do not balance loudness by hand. After `check_preset`, Oxidal plays every scene equally loud. Give a lead `level_db` 1.5 to 3.
- A scene that measures 10 dB hotter than the clean one is normal for a drive. It is evened out after the amp, so the gain stays.
- Less reverb with more gain. More delay on a lead. Keep the same reverb type in every scene, because its tail carries over.

## Go further than a pedalboard

For "surprise me", a story or a picture, use what a normal pedalboard cannot do. Build one idea and carry it through every scene:

| Idea                     | How                                                                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| One guitar, many players | Parallel paths as parts of an orchestra or band: an octave below with a slow Swell for cellos, held chords for horns    |
| Play over yourself       | Hold catches a chord and keeps it while the paths around it stay free for a melody. Moment repeats and reverses phrases |
| A journey                | Each scene is a place or a year. Change the medium, the room and the width, not only the gain                           |
| Something that grows     | Two scenes with the same blocks and far values, and a Morph between them                                                |

- **Clear the bottom.** Several wet or octave paths pile up below 150 Hz. Put a Filter with a low cut of 130 to 160 Hz on those paths or after them, and measure again.
- **Keep one path honest.** One path with a clear attack lets the player feel the strings under the effects.
- **Tell them how to play it.** Add one short note to each scene, such as "Hold a chord, then switch". A clever sound that the player cannot start is wasted.

## Notes

`add_note` keeps words with a preset and never changes its sound. `read_preset` shows the ones that are there as `player_notes`.

- **With `scene`:** one short line that Gig Mode shows below the scene name. Write what the hands must do, such as "Neck pickup, volume at 7".
- **Without `scene`:** a card on the rig's map, for a riff, a reminder or why the rig is built this way.

Add notes when the player asks, or offer them after a rig with scenes that need explaining.

## The rest of Oxidal

New presets stay out of the set list until the player wants them there: `app`, feature `library`, action `{"kind": "set_list", "member": true}`.

Rename one of the player's own presets by sending `name` with `edit_preset`; `changes` can be empty. With Play access, `app`, feature `library`, does it without a new version. An open session records both and can put the title back.

`app` reaches what the other tools do not: tempo, metronome, backing player, set list, levels, tuner, room EQ, guitars, switches, MIDI, bank and the start-up preset. Read a feature first: it shows the current values and the request format. Change only what the player asked for, and check the owner of a preset (`mine`) and its name before renaming it.

After turning knobs with `adjust`, or when the player turned some, `save_changes` keeps what plays now. Use `edit_preset` for changes to the chain.

## Words players use

| They say                    | Try, one at a time                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Harsh, fizzy                | Oxidal Filter after the cabinet with High cut near 7 to 9 kHz; a darker cabinet; less gain                    |
| Hiss between notes          | Oxidal Gate before the drive and amp; less gain                                                               |
| Hum, buzz, also under notes | Oxidal Hum first in the chain                                                                                 |
| Uneven picking              | Oxidal Compressor before the amp                                                                              |
| Muddy, boomy                | Low cut near 80 to 120 Hz; a 3 dB cut near 300 Hz with Oxidal EQ; a tighter drive before the amp; less reverb |
| Thin                        | A capture with more low end; a second amp in parallel; less low cut                                           |
| Lost in the band            | More mids with Oxidal EQ or from a mid-forward drive or amp; less reverb; less gain                           |
| Stiff, no feel              | Less gain; an edge of breakup capture; back off a compressor                                                  |
| Warmer                      | A darker amp or cabinet, or tape echo with lower Tone                                                         |
| Bigger                      | A second amp in parallel, a short room, stereo width; not more gain                                           |
| Too wet, far away           | Lower Mix first, then shorter decay                                                                           |

## Limits to be honest about

- CPU cannot be measured until the preset plays. Captures cost the most, and silent paths still run unless they sleep. Keep to about ten captures.
- When the player is in the Rig view and wants to hear changes, use `play` with `build_preset` or `edit_preset`. It saves, loads and stays on the same scene. The other loaded rigs are set aside, so it takes seconds. When the player is happy, offer to bring them back with `load_preset`, which can be silent for half a minute. For one quick knob move use `adjust`, which has no gap but is not saved.
- `load_preset` can stop the sound for some seconds, and it takes longer when many rigs are loaded. The `live` page lists what makes a gap.
- Drive levels before an amp depend on the player's guitar and input level. Offer to adjust them.
- `listen` narrows the choice, but the last step of matching a recording is the player's ear. Do not claim a preset is identical to a record.

## References

The `guide` tool serves the same pages over MCP. Search the long ones, do not read them whole.

| Page                                         | Use it for                                                                       |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| [songs](references/songs.md)                 | Backing tracks, chord sheets, scenes that follow a song, Morph                   |
| [live](references/live.md)                   | Gaps, the bank, gig check, soundcheck and Protect                                |
| [compare](references/compare.md)             | Sessions and undo, blind comparison, repairs, photos and practice                |
| [listening](references/listening.md)         | What the numbers mean and how to match a sound                                   |
| [chains](references/chains.md)               | Recipes from a pedalboard to wet/dry/wet, scene changes, editing step by step    |
| [assess](references/assess.md)               | Judging a whole rig: what to check first, noise, stereo, tails and cost          |
| [nam](references/nam.md)                     | The NAM format, Lite and Full, gain, gate, tone stack and other settings         |
| [captures](references/captures.md)           | Every amp, pedal and cabinet in Oxidal's presets, with character and ID          |
| [effects](references/effects.md)             | Oxidal's own effects and starting settings                                       |
| [effects-used](references/effects-used.md)   | Every effect in Oxidal's presets, all controls and the values presets really use |
| [lv2-catalogue](references/lv2-catalogue.md) | All LV2 effects of the supported packs                                           |
| [presets](references/presets.md)             | What each of Oxidal's presets is for, its gear and how to play it                |
| [format](references/format.md)               | How a preset is stored, for explaining one or a refusal                          |
| [oxidal/](references/oxidal/)                | Each Oxidal effect in depth, scenes, Morph, MIDI, Library, audio, CPU and LV2    |
