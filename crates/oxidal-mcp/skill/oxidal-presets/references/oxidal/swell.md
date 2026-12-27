<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Swell

Swell fades in each new note instead of letting it start on the pick, like a
volume pedal worked by your playing. It is Oxidal's own code in `native/swell`
and needs only the LV2 headers.

| Plugin                | URI                              |
| --------------------- | -------------------------------- |
| Oxidal Swell (Mono)   | `urn:oxidal:plugin:swell#mono`   |
| Oxidal Swell (Stereo) | `urn:oxidal:plugin:swell#stereo` |

Both are in one binary, `oxidal_swell.so`, in the bundle `oxidal-swell.lv2`.

## Controls

Scenes and MIDI can change every control.

| Control     | Symbol        | Range         | Default | What it does                                                               |
| ----------- | ------------- | ------------- | ------- | -------------------------------------------------------------------------- |
| Threshold   | `threshold`   | −70 to −10 dB | −45 dB  | How loud a note must be to count. Quieter playing stays silent.            |
| Sensitivity | `sensitivity` | 0 to 100%     | 50%     | How big a jump in level starts a new swell while a note rings. 0 is never. |
| Swell time  | `time`        | 20 ms to 4 s  | 600 ms  | Length of the fade-in.                                                     |
| Release     | `release`     | 10 ms to 5 s  | 300 ms  | Length of the fade-out once the note has died away.                        |
| Curve       | `curve`       | 0 to 100%     | 50%     | Shape of the fade. 0 is linear; higher values start more slowly.           |
| Mix         | `mix`         | 0 to 100%     | 100%    | 100 is fully swelled. Lower values blend the unswelled signal back in.     |

At Sensitivity 100 a 2 dB jump starts a new swell; at 1 it takes 20 dB.

## How it works

```mermaid
flowchart LR
    In[Input] --> Fast[Fast level follower]
    In --> Slow[Slow level follower]
    Fast --> Gate{Above Threshold?}
    Gate -->|Yes| Up[Fade in over Swell time]
    Gate -->|6 dB below| Down[Fade out over Release]
    Fast --> Pick{Jump above the slow follower?}
    Slow --> Pick
    Pick -->|New pick| Re[Fade out in 4 ms, then swell again]
    Up --> Gain[Gain applied to input]
    Down --> Gain
    Re --> Gain
```

- One follower listens to the louder stereo side, so both sides fade together
  and the stereo image is kept.
- A new pick never cuts the sound. The current swell fades out over 4 ms and
  the next begins. Picks are counted at least 50 ms apart.
- Swell time, Curve and Mix glide to a new value over about 20 ms, so a scene
  change never steps the output.
- The input is never delayed, and the plugin reports no latency.
- Nothing is allocated while audio runs.

## Build and test

```sh
cmake -S native/swell -B build/swell -DCMAKE_BUILD_TYPE=Release
cmake --build build/swell && ctest --test-dir build/swell
```

The test checks that:

- a note below Threshold is silent, and a note above it starts silent and
  reaches the input level;
- every swell rises steadily and ends at full level, for Curve 0, 50 and 100;
- a linear swell reaches full level on time at 20 ms, 600 ms and 4 s, at 48 and
  96 kHz;
- changing Swell time, Curve or Mix during a swell never steps the gain;
- Release fades to silence and the next note swells again;
- a loud pick restarts the swell through the 4 ms fade, and Sensitivity 0 does
  not restart it;
- both stereo sides take the same gain;
- Mix 0 is bit-exact dry, and a finished swell is bit-exact input; and
- invalid input and control values stay finite.

The Linux build (`pnpm build:linux`) builds, tests and packages Swell
beside Hold and Pitch. To install a build by hand, copy
`build/swell/oxidal-swell.lv2` into a directory on the daemon's `LV2_PATH` (on
the image, `/usr/local/lib/lv2`) and restart the daemon.

To check the bundle with the LV2 test tool (see
LV2 host):

```sh
oxidal-plugin-check --bundle build/swell/oxidal-swell.lv2/ --sample-rate 48000 --frames 48
```

Both plugins should report `usable` with `latency_frames` 0.

Algorithm sources: `native/swell/REFERENCES.md`.
