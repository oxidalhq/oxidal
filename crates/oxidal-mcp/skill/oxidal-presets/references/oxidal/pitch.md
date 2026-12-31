<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Pitch

Pitch shifts your signal up or down by as much as two octaves. The Rust core runs both the global input control and the LV2 effect. A pitch block can sit
anywhere in a rig, such as on one parallel path, and not only inside a TONE3000
preset.

| Plugin                | URI                              |
| --------------------- | -------------------------------- |
| Oxidal Pitch (Mono)   | `urn:oxidal:plugin:pitch#mono`   |
| Oxidal Pitch (Stereo) | `urn:oxidal:plugin:pitch#stereo` |

Both are in one binary, `oxidal_pitch.so`, in the bundle `oxidal-pitch.lv2`.

## Global Transpose

Open **Transpose** beside Metronome in Rig, through **Tools** on a phone, or beside Tap in Perform. Step up or down in semitones from −12 to +12. Tap the power control to bypass and keep the interval. Reset returns to zero. Starting the device recalls the interval with the shift off.

The live guitar passes through trim and gate, then through Transpose once before any rig paths split. A preset with its own −1 block across all paths plays two semitones lower with global −1. A parallel harmony still plays its own interval. Neither the saved preset nor export settings change.

The tuner and dry DI hear physical tuning. Reamps, calibration, backing tracks and the click bypass this processor. With no audio running the selection applies to the next stream. The service shares settings through `GET` and `POST /api/v1/transpose` with `revision`, `enabled` and `semitones`. Add `smooth_chords` or `keep_tone` to turn those on. Leaving one out turns it off. Refresh after a conflict.

Two switches change how the shifted guitar sounds. Both start off and are kept with the interval.

- **Smooth chords** keeps chords and low strings steady. See Smooth chords.
- **Keep tone** puts back the brightness that a shift moves. See Keep tone.

The global live window spans 1 to 18 ms, or 1 to 30 ms with Smooth chords. Its nominal midpoint is 456 frames at 48 kHz, separate from graph alignment. Smooth chords reports 240 frames, the usual delay of a pick. The delay of an individual attack varies. At zero, global processing fades out to the original samples. Existing blocks still report their configured delay when enabled at zero.

## Block controls

| Control   | Symbol       | Range                              | Default | What it does                                      |
| --------- | ------------ | ---------------------------------- | ------- | ------------------------------------------------- |
| Enabled   | `enabled`    | Off or on                          | On      | Off fades to the dry signal.                      |
| Semitones | `semitones`  | −24 to +24                         | 0       | Amount of shift.                                  |
| Step      | `step`       | Off or on                          | On      | On moves in whole semitones.                      |
| Pitch mix | `mix`        | 0 to 1                             | 1       | Blend of dry and shifted signal, aligned in time. |
| Tonality  | `tonality`   | 1,000 to 20,000 Hz                 | 20,000  | 20,000 Hz is off.                                 |
| Buffer    | `window`     | 20, 30, 40, 60 ms or Smooth chords | 30 ms   | Analysis length.                                  |
| Input     | `input_mode` | Stereo, Left or Right              | Stereo  | Which input is shifted.                           |
| Keep tone | `keep_tone`  | 0 to 1                             | 0       | How much brightness to put back after the shift.  |
| Glide     | `glide`      | 0 to 2,000 ms                      | 0       | Time to slide to a new interval.                  |

Presets saved before Keep tone and Glide existed load with both off and sound the same.

The plugin reports its latency on the `latency` port. Oxidal uses that figure
to line up parallel paths around a Pitch block.

## Smooth chords

A shifter reads the guitar faster or slower than it arrives and jumps back into step where the wave repeats. An E power chord repeats every 24 ms, so an 18 ms window never finds a clean place to jump. Smooth chords looks across 30 ms. It also hears a new pick over ringing notes and moves to it at once, even in the middle of a jump.

Measured at 48 kHz with synthetic strings. Clean is the level of the wanted notes above everything else. Pick delay is the middle result over 40 picks on ringing notes.

| Shift | Power chord, live | 30 ms   | Smooth chords | Pick delay, live | 30 ms   | Smooth chords |
| ----- | ----------------- | ------- | ------------- | ---------------- | ------- | ------------- |
| −12   | 14.4 dB           | 20.4 dB | 20.3 dB       | 18.6 ms          | 30.0 ms | 4.8 ms        |
| −5    | 5.2 dB            | 23.7 dB | 23.9 dB       | 16.4 ms          | 24.7 ms | 3.6 ms        |
| −2    | 5.8 dB            | 27.8 dB | 27.9 dB       | 15.8 ms          | 20.1 ms | 3.8 ms        |
| −1    | 10.1 dB           | 28.8 dB | 28.9 dB       | 12.9 ms          | 17.2 ms | 4.1 ms        |
| +2    | 4.8 dB            | 27.9 dB | 27.4 dB       | 7.6 ms           | 13.7 ms | 6.2 ms        |
| +5    | 4.5 dB            | 21.6 dB | 21.6 dB       | 7.4 ms           | 11.0 ms | 9.2 ms        |

Use the plain live window for single notes shifted up by more than two semitones, where it answers a few milliseconds sooner. It also follows fast vibrato slightly more closely, by up to 6 cents on a held A. Smooth chords reports 5 ms to the graph, so a parallel dry path lines up with the picks. Held notes move between 1 and 30 ms behind. Dense open chords still waver at large shifts with any setting.

## Keep tone

Shifting down makes a guitar duller and shifting up makes it thinner, because its treble moves with the notes. Keep tone moves the treble back above about 2 kHz. Across seven dry guitar recordings the average difference from the original tone, from 500 Hz to 8 kHz, changed as follows.

| Shift | Off     | On     |
| ----- | ------- | ------ |
| −12   | 11.1 dB | 3.8 dB |
| −5    | 4.6 dB  | 2.3 dB |
| −2    | 2.1 dB  | 1.5 dB |
| +2    | 2.4 dB  | 1.7 dB |
| +5    | 4.3 dB  | 2.4 dB |
| +12   | 8.7 dB  | 3.9 dB |

It stops at one octave of correction and raises hiss along with the treble when tuning down.

## Glide

Glide slides evenly in semitones from the current interval to the next. Set it above zero, then change Semitones by hand or from a mapped controller for dives and steps. Scenes cannot change Semitones, because Pitch reports a delay. Turning the block on starts at the chosen interval without a slide.

## Engine and comparison

The Rust core ports the MIT TONE3000 v0.0.14 engine. The Rust adapter preserves the original port order, including Mix at index 9 for mono and 11 for stereo. Native TONE3000 presets retain their own implementation.

Run `cargo test --locked -p oxidal-pitch-core` and `cargo build --locked --release -p oxidal-pitch`. Linux packages install the Rust library as `oxidal_pitch.so` with the LV2 descriptions and notices. For an older appliance, refresh the development helper before installing the changed bundle.

For a numerical comparison prepare the pinned checkouts with `native/tone3000/build.py`. On macOS substitute `.dylib` for the Rust library suffix.

```sh
cmake -S native/pitch -B build/pitch -DCMAKE_BUILD_TYPE=Release \
  -DOXIDAL_PITCH_JUCE_SOURCE="$PWD/.local/tone3000/source/libs/juce" \
  -DOXIDAL_PITCH_TONE3000_SOURCE="$PWD/.local/tone3000/source" \
  -DOXIDAL_PITCH_RUST_LIBRARY="$PWD/target/release/liboxidal_pitch.so"
cmake --build build/pitch
ctest --test-dir build/pitch --output-on-failure
```

The optional comparison compiles the original engine independently. It covers the four original Buffer choices. It checks a maximum absolute sample error of 0.0001, exact latency reports, mono, stereo, serial instances, bypass and changes to controls and buffer sizes. Omit the Rust option in a separate build directory to check the original wrapper sample for sample.
