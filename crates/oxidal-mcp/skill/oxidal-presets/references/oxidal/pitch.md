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

The tuner and dry DI hear physical tuning. Reamps, calibration, backing tracks and the click bypass this processor. With no audio running the selection applies to the next stream. The service shares settings through `GET` and `POST /api/v1/transpose` with `revision`, `enabled` and `semitones`. Refresh after a conflict.

The global live window spans 1 to 18 ms. Its nominal midpoint is 456 frames at 48 kHz, separate from graph alignment. The delay of an individual attack varies. At zero, global processing fades out to the original samples. Existing blocks still report their configured delay when enabled at zero.

## Block controls

| Control   | Symbol       | Range                 | Default | What it does                                      |
| --------- | ------------ | --------------------- | ------- | ------------------------------------------------- |
| Enabled   | `enabled`    | Off or on             | On      | Off fades to the dry signal.                      |
| Semitones | `semitones`  | −24 to +24            | 0       | Amount of shift.                                  |
| Step      | `step`       | Off or on             | On      | On moves in whole semitones.                      |
| Pitch mix | `mix`        | 0 to 1                | 1       | Blend of dry and shifted signal, aligned in time. |
| Tonality  | `tonality`   | 1,000 to 20,000 Hz    | 20,000  | 20,000 Hz is off.                                 |
| Buffer    | `window`     | 20, 30, 40 or 60 ms   | 30 ms   | Analysis length.                                  |
| Input     | `input_mode` | Stereo, Left or Right | Stereo  | Which input is shifted.                           |

The plugin reports its latency on the `latency` port. Oxidal uses that figure
to line up parallel paths around a Pitch block.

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

The optional comparison compiles the original engine independently. It checks a maximum absolute sample error of 0.0001, exact latency reports, mono, stereo, serial instances, bypass and changes to controls and buffer sizes. Omit the Rust option in a separate build directory to check the original wrapper sample for sample.
