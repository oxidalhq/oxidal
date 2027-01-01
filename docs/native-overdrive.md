<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Oxidal Overdrive

Oxidal Overdrive clips a copy of the guitar softly and adds it to the clean sound. Play softer and it gets cleaner. It is an original Rust LV2 effect in mono and stereo.

| Control | Symbol  | Range         | Default | What it does                                                                                    |
| ------- | ------- | ------------- | ------- | ----------------------------------------------------------------------------------------------- |
| Drive   | `drive` | 0 to 100 %    | 35      | Gain into the clip: 0 to 36 dB, 3.6 dB for each 10 %. At 35 it is 12.6 dB                       |
| Tone    | `tone`  | 0 to 100 %    | 50      | Tilts treble against bass around 700 Hz, after the clip: −10 dB at 0, even at 50, +10 dB at 100 |
| Body    | `body`  | 0 to 100 %    | 30      | Lowest sound that is driven: 480 Hz at 0, 257 Hz at 30, 170 Hz at 50, 60 Hz at 100              |
| Level   | `level` | −24 to +12 dB | 0       | Output level                                                                                    |

- **Bundle:** `oxidal-overdrive.lv2`; binary `oxidal_overdrive.so`.
- **URIs:** `urn:oxidal:plugin:overdrive#mono` and `#stereo`.
- **Source:** `crates/oxidal-overdrive`; original code and no third-party DSP.
- **References:** [`crates/oxidal-overdrive/REFERENCES.md`](../crates/oxidal-overdrive/REFERENCES.md).

## How it works

```mermaid
flowchart LR
  In --> HP[High-pass from Body] --> Clip[Gain from Drive, then soft clip] --> Sum((+))
  In -->|clean| Sum
  Sum --> Tone --> Level[Level, less what Drive added] --> Out
```

- The clean sound is always in the mix. Low notes reach the clip weakened by Body, so they stay tighter.
- Drive also turns the output down by a fixed amount, so it changes the dirt more than the loudness.
- Even at Drive 0 it is not neutral: quiet notes get about 3 dB more around 1 kHz, and the top above 5 kHz is rolled off. Bypass it for the clean sound.
- All controls glide within about 30 ms. Stereo clips each side on its own.
- It reports no latency. Its filters hold the sound back by about 0.1 ms: 4 samples at 48 kHz. The clean part is delayed alike.

## How it reacts to input level

Calculated by running the code on a 196 Hz sine at 48 kHz, Tone 50, Body 30, Level 0. Each cell shows output beside input in dB, then all harmonics as a share of the note.

| Input peak | Drive 0  | Drive 35 | Drive 70 | Drive 100 |
| ---------- | -------- | -------- | -------- | --------- |
| −40 dBFS   | +1, 0%   | 0, 0.2%  | +3, 3%   | +7, 17%   |
| −28 dBFS   | +1, 0.1% | −1, 2%   | −2, 17%  | −2, 32%   |
| −20 dBFS   | +1, 0.4% | −2, 8%   | −7, 25%  | −9, 33%   |
| −14 dBFS   | +1, 1.5% | −5, 13%  | −11, 24% | −13, 27%  |
| −8 dBFS    | 0, 3%    | −7, 13%  | −14, 18% | −16, 19%  |

- At 35, a 12 dB softer note has far less dirt. At 100, most playing is clipped and touch matters less.
- From about −20 dBFS at Drive 70 and up, the clean peak rises above the clipped part, so the share of harmonics falls again.
- A quieter guitar needs more Drive. A hotter one, or a boost before it, needs less.
- Drive raises hiss and hum between notes: by up to 17 dB around 1 kHz at 100.

**Loudness over the whole Drive range:** Oxidal's built-in guitar phrase at −18 dB peak stays within 1.7 dB (LUFS, Body 30). A 10 dB quieter phrase gets 7 dB louder towards 100, and an 8 dB hotter one gets 6 dB quieter. Measure scene levels with Even out after a large change.

## Where to put it

- **Before the amp or capture, and before the cabinet:** the normal place.
- **After a wah,** so the wah decides what is clipped. Before the wah, the wah sweeps the clipped sound instead.
- **With [Fuzz](native-fuzz.md):** before it, Overdrive pushes the fuzz harder. After it, the fuzz is already flat, so touch is mostly gone. Start with one of them.
- **After [Sustain](native-sustain.md) and [Swell](native-swell.md),** which need the picking.
- **Before [Echo](native-echo.md) and reverb.** After them it clips repeats and tails together with new notes.
- **[Gate](native-gate.md) before it** if hiss between notes is a problem. After it, notes and hiss are closer together.

**As a boost into an amp:** keep Drive at 0 to 15, Body at 0 to 30, and raise Level by 4 to 10 dB. Most of the dirt then comes from the amp, and less bass reaches it. This needs an amp or capture that reacts to a hotter input. If the sound only gets louder, raise Drive instead.

## When to choose something else

- **Oxidal Fuzz, voice Full:** for hard, compressed dirt, a lopsided or sputtering clip (Bias), or a Mix control. It has up to 48 dB of gain and drives the whole low end.
- **An amp or pedal capture:** when the player wants one particular amp or pedal. Overdrive copies none.
- **[Oxidal Sustain](native-sustain.md):** for longer notes without more dirt.

## Starting settings

Worked out from the measurements. **Not yet heard.**

| Use                           | Drive | Tone | Body | Level |
| ----------------------------- | ----- | ---- | ---- | ----- |
| Light edge that follows touch | 30    | 50   | 30   | 0     |
| Boost into an amp             | 5     | 55   | 15   | +7    |
| Tight rhythm                  | 55    | 50   | 5    | 0     |
| Thicker lead                  | 75    | 40   | 60   | +2    |

## Checking a rig

| What the player notices              | Likely cause                          | Change first                             |
| ------------------------------------ | ------------------------------------- | ---------------------------------------- |
| Hardly any dirt                      | Quiet guitar, or low Drive            | Raise `drive` by 15                      |
| Soft playing is not clean            | Too much gain before the clip         | Lower `drive`, or the boost before it    |
| Low notes or chords are muddy        | The low end is driven                 | Lower `body`, then `drive`               |
| Thin sound                           | Little low end reaches the clip       | Raise `body`, then lower `tone`          |
| Harsh top                            | Too bright, or no cabinet after it    | Lower `tone`; check the cabinet          |
| Hard picking gets quieter than clean | The clip holds loud notes down        | Raise `level`, or lower `drive`          |
| As a boost it only adds volume       | The amp does not react to input level | Raise `drive`, lower `level`             |
| Noise between notes                  | Drive raises it                       | Lower `drive`, then add a gate before it |

## Limits

- Nothing here has been checked by ear, on the Raspberry Pi or in a Linux plugin host. All numbers come from generated sounds on a Mac, at 44.1, 48 and 96 kHz.
- It clips both halves of the wave alike, so a single note gains odd harmonics only.
- Clipping still folds some off-key sound back. For a 1319 Hz note at −20 dBFS it is 67 dB or more under the harmonics at every Drive. For 3001 Hz at 48 kHz it is 62 dB under at Drive 100. Fuzz Full, measured the same way, gives 61 dB at Drive 100.
- There is no Mix control.

```sh
cargo test -p oxidal-overdrive
cargo run --release -p oxidal-overdrive --example overdrive_bench
```
