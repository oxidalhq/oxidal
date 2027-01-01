<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Pitch

Pitch shifts your signal up or down by as much as two octaves. The same Rust core runs the LV2 block and the global Transpose control. A Pitch block can sit anywhere in a rig, such as on one parallel path.

| Plugin                | URI                              |
| --------------------- | -------------------------------- |
| Oxidal Pitch (Mono)   | `urn:oxidal:plugin:pitch#mono`   |
| Oxidal Pitch (Stereo) | `urn:oxidal:plugin:pitch#stereo` |

Both are in one binary, `oxidal_pitch.so`, in the bundle `oxidal-pitch.lv2`.

## How it works

Pitch writes the guitar to a short memory and reads it back faster or slower. When the read point runs out of room, it jumps to a place where the wave looks alike and crossfades. The order is: read, Keep tone, Tonality, Pitch mix, Enabled fade.

Every frequency moves by the same ratio, so the guitar's treble moves with the notes. Chords are shifted whole. Pitch does not know the key, so a harmony is always a fixed interval.

## Block controls

| Control   | Symbol       | Range                              | Default | What it does                                                 |
| --------- | ------------ | ---------------------------------- | ------- | ------------------------------------------------------------ |
| Enabled   | `enabled`    | Off or on                          | On      | Off fades to the dry signal and reports no delay             |
| Semitones | `semitones`  | −24 to +24                         | 0       | Amount of shift                                              |
| Step      | `step`       | Off or on                          | On      | On rounds to whole semitones. Turn it off for fine detuning  |
| Pitch mix | `mix`        | 0 to 1                             | 1       | Blend of dry and shifted signal. 1 is shifted only           |
| Tonality  | `tonality`   | 1,000 to 20,000 Hz                 | 20,000  | Above this frequency the dry sound is kept. 20,000 Hz is off |
| Buffer    | `window`     | 20, 30, 40, 60 ms or Smooth chords | 30 ms   | How far back it may look for a clean jump                    |
| Input     | `input_mode` | Stereo, Left or Right              | Stereo  | Left or Right sends that one side to both outputs            |
| Keep tone | `keep_tone`  | 0 to 1                             | 0       | How much brightness to put back after the shift              |
| Glide     | `glide`      | 0 to 2,000 ms                      | 0       | Time to slide to a new interval                              |

Presets saved before Keep tone and Glide existed load with both off and sound the same.

- **Buffer:** Smooth chords is the first choice for chords, low strings and downward shifts. 40 and 60 ms look further back, report more delay and can answer a pick later.
- **Pitch mix:** the dry part is delayed by only 1 to 2 ms, while the shifted part moves between that and the full Buffer. A pick can arrive twice. For a tight blend, use Smooth chords or a parallel path.
- **Glide** slides evenly in semitones. Turning the block on starts at the chosen interval without a slide. For a slide through the notes between semitones, Step can stay on.

## Delay

The block reports 11 ms with the 20 ms Buffer, 16 ms with 30, 21 ms with 40, 31 ms with 60 and 5 ms with Smooth chords.

Oxidal uses this figure to line up parallel paths, so other paths wait for Pitch. The real delay of each note varies around it. Delays of Pitch blocks in a row add up. An enabled block at 0 semitones still reports its delay, so turn Enabled off in the saved preset or remove the block when it is unused.

## Smooth chords

An E power chord repeats every 24 ms, so an 18 ms window never finds a clean place to jump. Smooth chords looks across 30 ms. It also hears a new pick over ringing notes and moves to it at once.

Measured at 48 kHz with synthetic strings. Clean is the level of the wanted notes above everything else. Pick delay is the middle result over 40 picks on ringing notes. **Live** is the 18 ms window of global Transpose; a block does not offer it.

| Shift | Power chord, live | 30 ms   | Smooth chords | Pick delay, live | 30 ms   | Smooth chords |
| ----- | ----------------- | ------- | ------------- | ---------------- | ------- | ------------- |
| −12   | 14.4 dB           | 20.4 dB | 20.3 dB       | 18.6 ms          | 30.0 ms | 4.8 ms        |
| −5    | 5.2 dB            | 23.7 dB | 23.9 dB       | 16.4 ms          | 24.7 ms | 3.6 ms        |
| −2    | 5.8 dB            | 27.8 dB | 27.9 dB       | 15.8 ms          | 20.1 ms | 3.8 ms        |
| −1    | 10.1 dB           | 28.8 dB | 28.9 dB       | 12.9 ms          | 17.2 ms | 4.1 ms        |
| +2    | 4.8 dB            | 27.9 dB | 27.4 dB       | 7.6 ms           | 13.7 ms | 6.2 ms        |
| +5    | 4.5 dB            | 21.6 dB | 21.6 dB       | 7.4 ms           | 11.0 ms | 9.2 ms        |

In global Transpose, leave Smooth chords off for single notes shifted up by more than two semitones, where the live window answers a few milliseconds sooner. Dense open chords still waver at large shifts with any setting.

## Keep tone

Shifting down makes a guitar duller and shifting up makes it thinner. Keep tone moves the treble back above about 2 kHz. Across seven dry guitar recordings the average difference from the original tone, from 500 Hz to 8 kHz, changed as follows.

| Shift | Off     | On     |
| ----- | ------- | ------ |
| −12   | 11.1 dB | 3.8 dB |
| −5    | 4.6 dB  | 2.3 dB |
| −2    | 2.1 dB  | 1.5 dB |
| +2    | 2.4 dB  | 1.7 dB |
| +5    | 4.3 dB  | 2.4 dB |
| +12   | 8.7 dB  | 3.9 dB |

It stops at one octave of correction and raises hiss along with the treble when tuning down.

## Input level and place in the chain

- Level hardly matters. With Smooth chords, a very faint pick may not be caught early.
- **Before drive and the amp:** the normal place. The amp receives notes that are already shifted.
- **After the amp or cabinet:** the tone of the amp and speaker moves with the notes.
- **Before delay and reverb:** after them, tails and repeats are shifted too.

## Mono, stereo and scenes

- Stereo finds its jumps from both sides together, so the image stays in step. Sides with opposite polarity cancel in that search.
- There is no tail. Enabled, Pitch mix, Tonality and Keep tone fade over 25 ms.
- **Scenes cannot change any Pitch control**, because Pitch reports a delay. Use a bypass target, or put Pitch on its own path and change the path's level. To change Semitones live, move the control by hand or map a controller.
- While a rig plays, an edit that changes the reported delay is refused. That covers Buffer and Enabled, so choose them when you build the preset.

## When to choose it

- **Choose the block** for a harmony, an octave layer, a detuned double, or one preset in another tuning.
- **Choose global Transpose instead** to retune every preset.
- **Choose Oxidal Motion instead** for chorus or vibrato, which add no reported delay.
- **Choose Oxidal Bloom in Shimmer mode instead** for pitch that climbs in a reverb tail.

## Checking a rig

| What the player notices       | Likely cause                                 | Change first                       |
| ----------------------------- | -------------------------------------------- | ---------------------------------- |
| Chords or low strings warble  | Buffer is too short for the wave to repeat   | Buffer to Smooth chords            |
| Playing feels late            | Pick delay, or several Pitch blocks in a row | Buffer to Smooth chords            |
| Picks sound doubled           | Dry and shifted parts arrive apart           | Pitch mix to 1, or a parallel path |
| Dull when tuned down          | Treble moved down with the notes             | Keep tone up                       |
| Hiss when tuned down          | Keep tone raises the treble                  | Keep tone down                     |
| Notes jump, not slide         | Glide is 0                                   | Glide up                           |
| Harmony has wrong notes       | The interval is fixed, not in a key          | Semitones                          |
| Every rig is in the wrong key | Global Transpose is on                       | Transpose off                      |

## Global Transpose

Open **Transpose** beside Metronome in Rig, through **Tools** on a phone, or beside Tap in Perform. It runs from −12 to +12 semitones. The power control bypasses it and keeps the interval. Starting the device recalls the interval with the shift off.

- The live guitar passes trim and gate, then Transpose once, before any paths split. It adds to a preset's own Pitch blocks and changes no saved preset or export setting.
- The tuner and dry DI hear physical tuning. Reamps, calibration, backing tracks and the click are not shifted.
- **Smooth chords** and **Keep tone** are switches here. Both start off and are kept with the interval.
- `GET` and `POST /api/v1/transpose` use `revision`, `enabled` and `semitones`, with optional `smooth_chords` and `keep_tone`. Leaving one of those two out turns it off. Refresh after a conflict.
- Its middle delay is 9.5 ms, or 5 ms with Smooth chords, separate from the rig's own alignment. At zero it fades out to the original samples.

## Limits

- Results above come from synthetic strings and recordings. This page has no record of a listening check or a hardware latency measurement.
- It supports 44.1 to 192 kHz.

## Engine and comparison

The Rust core ports the MIT TONE3000 v0.0.14 engine. Smooth chords, Keep tone and Glide are Oxidal's additions. The Rust adapter keeps the original port order. Native TONE3000 presets retain their own implementation. Sources: `crates/oxidal-pitch/REFERENCES.md`.

Run `cargo test --locked -p oxidal-pitch-core` and `cargo build --locked --release -p oxidal-pitch`. For an older appliance, refresh the development helper before installing the changed bundle.

An optional build compares the port with the original engine for the four original Buffer choices, with a largest sample error of 0.0001. Prepare the pinned checkouts with `native/tone3000/build.py`. On macOS use `.dylib`. Omit the Rust option to check the original wrapper alone.

```sh
cmake -S native/pitch -B build/pitch -DCMAKE_BUILD_TYPE=Release \
  -DOXIDAL_PITCH_JUCE_SOURCE="$PWD/.local/tone3000/source/libs/juce" \
  -DOXIDAL_PITCH_TONE3000_SOURCE="$PWD/.local/tone3000/source" \
  -DOXIDAL_PITCH_RUST_LIBRARY="$PWD/target/release/liboxidal_pitch.so"
cmake --build build/pitch
ctest --test-dir build/pitch --output-on-failure
```
