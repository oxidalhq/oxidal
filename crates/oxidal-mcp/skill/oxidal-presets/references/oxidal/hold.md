<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Hold

Switch Hold on and what you are playing keeps ringing as a steady drone while
you play over it. Hold is Oxidal's own code in `native/hold` and needs only the
LV2 headers.

| Plugin               | URI                             |
| -------------------- | ------------------------------- |
| Oxidal Hold (Mono)   | `urn:oxidal:plugin:hold#mono`   |
| Oxidal Hold (Stereo) | `urn:oxidal:plugin:hold#stereo` |

Both are in one binary, `oxidal_hold.so`, in the bundle `oxidal-hold.lv2`.

## Controls

| Control | Symbol    | Range         | Default | What it does                                                                 |
| ------- | --------- | ------------- | ------- | ---------------------------------------------------------------------------- |
| Hold    | `hold`    | Off or on     | Off     | On captures the sound. Off releases it.                                      |
| Attack  | `attack`  | 10 ms to 5 s  | 300 ms  | How fast the held sound fades in.                                            |
| Release | `release` | 10 ms to 10 s | 1.5 s   | How fast it fades out.                                                       |
| Level   | `level`   | −40 to +6 dB  | 0 dB    | Level of the held sound.                                                     |
| Dry     | `dry`     | Off or on     | On      | Off leaves only the held sound.                                              |
| Focus   | `focus`   | 0 to 100%     | 80%     | How much non-note sound, such as hiss, room and fizz, is left out.           |
| Width   | `width`   | 0 to 100%     | 50%     | Stereo plugin only. 100 keeps the captured stereo image; 0 holds the centre. |

A footswitch can be assigned to Hold. Whether it is momentary or latching
depends on the switch.

## How the controls work together

- **Press after the note has settled.** Hold uses the last tenth of a second before the switch (107 ms at 48 kHz), pick attack included.
- **Focus and Width are read only when Hold switches on.** Changing them during a held sound does nothing until the next capture.
- **Level** acts on the sound held now. That sound keeps the level it was played at and is added to the dry sound, so the total is louder. Try −6 dB for a pad.
- **Level and Dry are not smoothed inside Hold.** Level is read once per audio block and Dry switches between two blocks. A scene change ramps Level from outside, but not Dry, so keep `dry` the same in every scene.
- **For a new chord,** switch Hold off and on. The new sound replaces the old one at once, even during a long Release.

## Where to put it

- **Before other effects:** leave Focus at 80 to hold the note and its
  harmonics without the noise around it.
- **At the end of a chain:** Focus 0 captures everything the earlier effects
  produce. The Rig editor sets it for a Hold added there. A recipe keeps the
  default 80, so send `focus: 0`.
- **Before a distorting amp:** the held chord and the notes over it distort
  together. After the amp they stay separate.
- **Before Echo or Bloom:** the held sound feeds them all the time.
- **In its own parallel path:** turn `dry` off, or the dry sound is added twice.
- **With a flanger or phaser:** Hold after it freezes one moment of the sweep.
  Put the flanger after Hold to keep the held sound moving.

## How it works

```mermaid
flowchart LR
    In[Input] --> Dry[Dry path, no delay]
    In --> Cap[Capture two frames when Hold goes on]
    Cap --> Focus[Focus: keep bins near spectral peaks]
    Focus --> Width[Width: pull sides toward the centre]
    Width --> Synth[Resynthesise every quarter frame]
    Synth --> Mix[Output]
    Dry --> Mix
```

- When Hold goes on, the newest frame (about 85 ms) and the one a quarter-frame
  before it are analysed.
- Each frequency bin keeps its level and keeps turning its phase at the rate
  measured between those two frames. A held note stays the same note, with its
  harmonics.
- Focus keeps only the bins within two of a spectral peak and turns the rest
  down, then restores the overall loudness.
- Each stereo side follows its own input, so a mono source stays mono.
- The dry path has no latency, and the plugin reports none.
- Every buffer is allocated when the plugin is created. The audio function only
  computes. Frame length doubles at 96 kHz and again above 100 kHz, so the
  duration stays the same.

When Oxidal measures loudness to even out scenes, it feeds two seconds of a
reference riff into a fresh Hold before switching Hold on. A scene that is only
a held pad is then measured with a real note in it.

## Scenes, tails and stereo

- **A scene turns `hold` on:** it captures what was played just before.
- **The next scene also has `hold` on:** the same sound goes on. With `hold` off
  it fades over Release.
- **The preset starts with `hold` on:** Hold's memory is still empty, so it holds
  silence. Start on a scene with `hold` off.
- **A scene turns the block off,** or silences its path: the sound fades with the
  scene fade, and comes back with the block if `hold` is still on.
- The mono plugin has one output. In the stereo plugin, the default Width 50
  halves the difference between the sides.

## When to choose it

Choose Hold for one chord as a steady drone. To keep a reverb tail use Freeze in
Bloom. For a phrase that repeats with its rhythm use
Moment. For single notes that keep singing use
Sustain.

## Checking a rig

| What the player notices        | Likely cause                        | Change first                           |
| ------------------------------ | ----------------------------------- | -------------------------------------- |
| Nothing is held                | Hold was on when the preset started | `hold` off, then on while a note rings |
| Rough drone                    | Pick attack was captured            | Switch a little later                  |
| Effects missing from the drone | Focus 80 at the end of the chain    | `focus` to 0, then hold again          |
| Hiss in the drone              | Low Focus                           | `focus` to 80, then hold again         |
| Focus or Width does nothing    | They are read at the capture        | Hold again                             |
| Drone covers the playing       | As loud as the captured chord       | `level` to −6 dB or less               |
| Starts too slowly              | Long Attack                         | `attack` down                          |
| Dry too loud in a parallel rig | Hold passes dry in its path         | `dry` off there                        |

## Limits

- It holds one moment. Vibrato and strumming stop.
- The Focus rules are Oxidal's own.
- The tests use generated tones, not a real guitar. No Raspberry Pi timing or
  listening test of Hold is recorded here.

## Build and test

```sh
cmake -S native/hold -B build/hold -DCMAKE_BUILD_TYPE=Release
cmake --build build/hold && ctest --test-dir build/hold
```

The test holds a 220 Hz tone and checks that:

- the drone stays within 1 dB of the captured level after the input stops, at
  48 and 96 kHz;
- Release reaches silence;
- the dry signal is bit-exact while Hold is off;
- the two stereo sides differ; and
- invalid input and control values stay finite.

To install a build by hand, copy `build/hold/oxidal-hold.lv2` into a directory
on the daemon's `LV2_PATH` (on the image, `/usr/local/lib/lv2`) and restart the
daemon.

Algorithm sources: `native/hold/REFERENCES.md`.
