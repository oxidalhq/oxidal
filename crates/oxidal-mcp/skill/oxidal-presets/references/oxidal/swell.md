<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Swell

Swell fades in each new note instead of letting it start on the pick, like a volume pedal worked by your playing. It is Oxidal's own code in `native/swell` and needs only the LV2 headers.

| Plugin                | URI                              |
| --------------------- | -------------------------------- |
| Oxidal Swell (Mono)   | `urn:oxidal:plugin:swell#mono`   |
| Oxidal Swell (Stereo) | `urn:oxidal:plugin:swell#stereo` |

Both are in one binary, `oxidal_swell.so`, in the bundle `oxidal-swell.lv2`.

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

- Swell only turns the input up and down. It adds no sound of its own and cannot make a note last longer.
- A new pick over a ringing note never cuts the sound. The current swell fades out over at most 4 ms and the next begins. Picks are counted at least 50 ms apart.
- A note that starts while Release is still fading carries on upward from that level, so part of its pick can be heard.

## Controls

Scenes and MIDI can change every control.

| Control     | Symbol        | Range         | Default | What it does                                                               |
| ----------- | ------------- | ------------- | ------- | -------------------------------------------------------------------------- |
| Threshold   | `threshold`   | −70 to −10 dB | −45 dB  | How loud a note must be to count. Quieter playing stays silent at Mix 100. |
| Sensitivity | `sensitivity` | 0 to 100%     | 50%     | How big a jump in level starts a new swell while a note rings. 0 is never. |
| Swell time  | `time`        | 20 ms to 4 s  | 600 ms  | Length of the fade-in.                                                     |
| Release     | `release`     | 10 ms to 5 s  | 300 ms  | Length of the fade-out once the note has died away.                        |
| Curve       | `curve`       | 0 to 100%     | 50%     | Shape of the fade. 0 is linear; higher values start more slowly.           |
| Mix         | `mix`         | 0 to 100%     | 100%    | 100 is fully swelled. Lower values blend the unswelled signal back in.     |

- **Sensitivity:** the jump needed is 20 dB at 1, 11 dB at 50 and 2 dB at 100. Lower settings let a soft legato line share one swell.
- **Swell time and Curve work together.** Halfway through the time, the gain is 50% at Curve 0, 18% at 50 and 6% at 100. A high Curve therefore feels like a longer swell.
- **Mix** below 100 brings the pick back. At 0 the output is exactly the input.
- **Starting points:** factory sounds mostly use Threshold −45 dB, Sensitivity 55 to 60, Swell time 700 ms to 2.2 s, Release 500 to 700 ms and Curve 60.

## Input level

Threshold is a fixed level in dB below full scale. A quiet guitar, or its volume turned down, may not reach it. Then nothing is heard at Mix 100.

The note counts as finished 6 dB below Threshold. With a strong note that stops dead this takes about a quarter of a second, and only then does Release begin.

## Place in the chain

- **Before drive and the amp:** Swell hears clear picks. The amp is driven harder as the note rises, so its tone changes during the swell.
- **After the amp:** the amp tone stays as it is and only the volume moves. Distortion flattens the picks, so raise Sensitivity. Amp hiss above Threshold can hold Swell open.
- **Before delay and reverb:** the usual choice for pads. The repeats and the tail are made from the swelled notes, and they ring on between notes.
- **After delay or reverb:** not advised. Swell fades the tails too, and repeats can count as new notes.

## Mono, stereo, delay and scenes

- One follower listens to the louder stereo side, so both sides fade together and the stereo image is kept.
- The input is never delayed, and the plugin reports no latency. It has no tail beyond Release.
- Swell time, Curve and Mix glide to a new value with a 20 ms time constant, so a change does not step the output. Threshold, Sensitivity and Release only affect what happens next.
- To switch Swell with a scene, change Mix between 0 and 100. A note already ringing keeps its place in the swell.

## When to choose it

- **Choose it** for pads, violin-like entries and hiding the pick.
- **Choose Oxidal Sustain with Dry off instead** when the note must also hold. It swells in after each pick and then keeps going.
- **Choose Oxidal Hold instead** to freeze a chord and play over it.
- **Avoid it** for fast parts. With a long Swell time, each new note starts again before the last one is loud.

## Checking a rig

| What the player notices          | Likely cause                                    | Change first                           |
| -------------------------------- | ----------------------------------------------- | -------------------------------------- |
| No sound at all                  | Playing stays under Threshold                   | Threshold down                         |
| Fast playing never gets loud     | Each pick starts the swell again                | Swell time down, then Sensitivity down |
| New notes do not swell           | The last note still rings and the jump is small | Sensitivity up                         |
| One note swells several times    | Small level changes count as picks              | Sensitivity down                       |
| The pick is still heard          | Mix is under 100, or Release is still fading    | Mix to 100, then Release down          |
| Noise stays between notes        | Hiss is above the closing level                 | Threshold up                           |
| The note fades before it is full | The string dies before the swell ends           | Swell time down, or Sustain before it  |

## Limits

- It follows the whole signal. In a chord, one newly picked string restarts the swell for all of them.
- The tests use sines and steady levels. A listening check of a Swell time change between scenes on the Raspberry Pi has not been done.

## Build and test

```sh
cmake -S native/swell -B build/swell -DCMAKE_BUILD_TYPE=Release
cmake --build build/swell && ctest --test-dir build/swell
```

The test covers silence below Threshold, the swell's shape and length at 48 and 96 kHz, control changes during a swell, Release, new picks, matched stereo sides, bit-exact dry sound at Mix 0 and invalid values.

The Linux build (`pnpm build:linux`) builds, tests and packages Swell beside Hold and Pitch. To install a build by hand, copy `build/swell/oxidal-swell.lv2` into a directory on the daemon's `LV2_PATH` (on the image, `/usr/local/lib/lv2`) and restart the daemon. Check it with the LV2 test tool:

```sh
oxidal-plugin-check --bundle build/swell/oxidal-swell.lv2/ --sample-rate 48000 --frames 48
```

Both plugins should report `usable` with `latency_frames` 0.

Algorithm sources: `native/swell/REFERENCES.md`.
