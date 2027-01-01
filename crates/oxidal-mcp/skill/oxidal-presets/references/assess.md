<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# Assess a whole rig

Use this before you improve a preset, or when the player says that something is wrong. Each effect's own page has a table "Checking a rig" for that effect.

## Which tool answers what

| Question                                            | Tool           | It cannot tell                                           |
| --------------------------------------------------- | -------------- | -------------------------------------------------------- |
| What is in it, in which order, in each scene?       | `read_preset`  | How it sounds                                            |
| Is there a likely mistake in the layout?            | its `review`   | An empty list only means that these checks found nothing |
| Are the scenes equally loud?                        | `check_preset` | Tone, and processing cost                                |
| Is it dark, harsh, noisy, narrow or washed out?     | `listen`       | The noise gate of the guitar's profile is not in it      |
| What plays now, and does the device keep up?        | `look`         | Anything about a preset that is not playing              |
| Which controls, latency and tail does a block have? | `find_gear`    | How it sounds in this rig                                |

`build_preset` and `edit_preset` return a `review` too, also with `only_check`.

## Order of checks

Work from the guitar to the output. An early fault changes everything after it.

1. **Read the recipe and its `review`.** Ask what each scene is for.
2. **Drive:** is each amp driven as hard as the part needs?
3. **Noise:** where does it start?
4. **Order:** drive, amp, cabinet, then echo and reverb, unless the recipe means something else.
5. **Stereo:** where does it start, and does a later block remove it?
6. **Scenes:** levels, tails and what changes at once.
7. **Cost:** only after the sound is right.

Change one thing, then compare. The topic `listening` explains the numbers.

## Level between blocks

- A block before an amp, drive, fuzz or compressor changes the sound, not only the loudness. The same change after the cabinet changes loudness only, unless a later block reacts to level.
- These Oxidal effects react to the level at their own place: Fuzz, Overdrive, Compressor, Sustain, Gate, Hum, Swell, Moment in Touch, and Echo in Tape, Heads, Bucket and Duck. Set them again after changing the gain before them.
- **Gate, Compressor and amp gain depend on how loud the guitar is.** Judge them at the level of a guitar set by Measure strum, a peak of about −18 dBFS, and again about 10 dB softer. A setting that is right for one loud recording can cut the player's quiet notes, or do nothing at all.
- **A pedal must earn its place.** Compare with and without it at the same loudness. If only the volume changed, set it again or leave it out. Leave it off in scenes where it makes no difference.
- Use `level_db` for a louder scene. Do not use drive for it.
- Parallel paths are added as they are. Two equal paths at level 1 are 6 dB louder than one. Paths that differ add up to less.
- `lufs` in `check_preset` is before the correction. A scene far above the others drives its amp harder or has more paths.
- The topic `nam` covers input level and the size of captures.

## Noise and gates

There can be three kinds of gate:

| Gate                          | Where                                  | Good for                     |
| ----------------------------- | -------------------------------------- | ---------------------------- |
| The guitar's profile          | Before the whole rig, for every preset | Hum and hiss of the guitar   |
| `gate…` settings of a capture | At the input of that TONE3000 block    | Noise going into one amp     |
| Oxidal Gate                   | Anywhere, first before the drive       | Noise in one preset or scene |

- Put a gate before the drive and amp first. They mostly make the guitar's own noise louder, and after them notes and noise are close together. Use one after a drive only when that block adds noise itself.
- Keep it before Echo, Bloom, Moment or Hold. After them it cuts their tails.
- Its threshold is a level at its own place. Scenes with different gain before it may each need their own.
- A gate works between notes only. Oxidal Hum also takes mains hum away under notes. Put it first, with no gate before it. The guitar profile's gate counts too: it must be off, and then Oxidal Gate can go right after Hum.
- A compressor lifts noise with the quiet notes. Put the gate before it.
- Two gates in a row can each cut note ends. Check the others before adding one.
- A gate hardly matters in a scene where echo or reverb fills the pauses. Leave it off there.
- `pause_noise_db` in `listen` shows the noise in the pauses, if the recording has one.

## Stereo

- Find the first block that makes the sides differ: a stereo effect, or paths with `pan`.
- **A mono effect after it ends the stereo picture.** In a recipe it gets half of left plus half of right, and both sides get its result. Sound that is opposite on the two sides disappears. Use `#stereo`, or move the mono block before the first stereo one.
- Motion in Rotary also adds the sides together, then makes its own picture.
- In `listen`, look at `width_percent` and `mono_loss_db`. On stage the sound may be played in mono.

## Tails across scenes

| The scene change        | What happens to an echo or reverb tail                 |
| ----------------------- | ------------------------------------------------------ |
| `set` `mix` to 0        | It rings on in Oxidal's Echo and Bloom                 |
| The block is in `off`   | It fades out within `fade_ms`, 15 ms unless set        |
| Its path gets no level  | The same. The path level comes after the path's blocks |
| The block is in `after` | It rings on while the paths before it change           |

A block that is off or silenced still hears the guitar. Turning it on soon after can bring back recent sound. Presets with unused paths asleep can behave differently.

Smooth controls move over `fade_ms`. Modes and switches change once. Oxidal's Echo, Motion, Bloom and Moment fade a mode change by themselves. Hold needs its switch to go on during playing: a preset that starts with `hold` on holds silence.

## Parallel paths

- A path with an effect at `mix` 100 needs a dry path beside it. With dry sound in both, the dry is added twice.
- Oxidal lines up paths around a block that reports latency. `facts` in `find_gear` names it, as for Pitch. An effect with no reported latency can still delay its own sound: Motion's Flanger B and C by 2.5 ms.
- Two amps can cancel part of each other. If a blend sounds thinner than each path alone, compare them in `listen`.

## Processing cost

- Count the captures first. The topic `nam` has tested numbers and sizes.
- A block that is off and a path that is silent still cost processing. Above 10 captures in a preset with several main paths, Oxidal tries to let unused paths sleep. `check_preset` can then measure only the first scene.
- To change pedals on one amp, use one chain and `off`. Use a second path only for a second amp, or for sounds that play together.
- Nothing measures the cost of a preset that is not playing. After the player has loaded it, read `telemetry` in `look`, in its busiest scene.

## Tell the player

Say what you read, what you measured and what you heard, and keep them apart. Name one change, why, and what should get better. Do not call a rig good because `review` is empty.
