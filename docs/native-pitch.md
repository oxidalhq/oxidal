# Oxidal Pitch

Pitch shifts your signal up or down by as much as two octaves. It builds the
TONE3000 pitch engine as a separate LV2 effect, so a pitch block can sit
anywhere in a rig, such as on one parallel path, and not only inside a TONE3000
preset.

| Plugin                | URI                              |
| --------------------- | -------------------------------- |
| Oxidal Pitch (Mono)   | `urn:oxidal:plugin:pitch#mono`   |
| Oxidal Pitch (Stereo) | `urn:oxidal:plugin:pitch#stereo` |

Both are in one binary, `oxidal_pitch.so`, in the bundle `oxidal-pitch.lv2`.

## Controls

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

## Where the engine comes from

- `PitchShift.h` and `PitchShift.cpp` are compiled unchanged from the TONE3000
  plugin revision pinned in
  [`native/tone3000/sources.json`](../native/tone3000/sources.json).
- CMake checks the files' hashes before building.
- Nothing is copied into this repository or downloaded during the build.

## Build and test

First prepare the pinned checkouts with `native/tone3000/build.py`. Then:

```sh
cmake -S native/pitch -B build/pitch -DCMAKE_BUILD_TYPE=Release \
  -DOXIDAL_PITCH_JUCE_SOURCE=<tone3000 checkout>/libs/juce \
  -DOXIDAL_PITCH_TONE3000_SOURCE=<tone3000 checkout>
cmake --build build/pitch && ctest --test-dir build/pitch
```

| Test                     | What it checks                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `pitch-wrapper-upstream` | The LV2 wrapper matches the engine sample for sample, across controls, sample rates and block sizes. |
| `pitch-bundle-load`      | Both plugins load through `lv2_descriptor`.                                                          |

`pnpm deploy:local lv2` packages Pitch with its licences. After installation,
both plugins appear in the effect list.

## Licences

| Part                  | Licence                                 |
| --------------------- | --------------------------------------- |
| Oxidal's LV2 wrapper  | MIT. It was ported from a PiPedal fork. |
| TONE3000 pitch engine | MIT                                     |
| JUCE 9.0.3            | AGPLv3 or a commercial JUCE licence     |

A binary linked with JUCE follows JUCE's terms. Oxidal publishes no JUCE-linked
binary until a commercial JUCE licence is in place. The bundle must carry every
notice that applies. See [third-party licensing](../THIRD_PARTY.md).
