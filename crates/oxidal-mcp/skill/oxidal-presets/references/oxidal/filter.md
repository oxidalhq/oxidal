<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Filter

Oxidal Filter removes low rumble and harsh highs in one block. It has a low cut and a high cut, each with its own slope. It changes tone only and adds no distortion.

## How it works

The signal passes the low cut, then the high cut, then Level. Both cuts share one Resonance control. With both cuts off and Level at 0 the signal is unchanged.

## Controls

| Control        | Symbol       | Range            | Default | What it does                                        |
| -------------- | ------------ | ---------------- | ------- | --------------------------------------------------- |
| Low cut        | `low_cut`    | 20 Hz to 2 kHz   | 20 Hz   | Removes what is below this frequency. Off at 20 Hz  |
| Low cut slope  | `low_slope`  | 6, 12, 24 dB/oct | 12      | Gentle, normal or steep                             |
| High cut       | `high_cut`   | 40 Hz to 20 kHz  | 20 kHz  | Removes what is above this frequency. Off at 20 kHz |
| High cut slope | `high_slope` | 6, 12, 24 dB/oct | 12      | Gentle, normal or steep                             |
| Resonance      | `resonance`  | 0 to 100%        | 0       | Raises the sound at each corner by up to 12 dB      |
| Level          | `level`      | −12 to +12 dB    | 0 dB    | Output level                                        |

- **The corner is 3 dB down.** At the set frequency the sound has already dropped by 3 dB. To keep a frequency untouched, set the corner well past it.
- **Slope** says how fast the sound falls past the corner. Two octaves past it, tests measure about 12, 24 and 48 dB of cut.
- **Resonance** acts on both cuts when both are on. It has no effect on a cut set to 6 dB/oct. At 100 the corner sits about 9 dB above the rest: 12 dB of lift less the 3 dB drop.
- **Keep Low cut below High cut.** If they cross, little is left.

Starting points, chosen as suggestions: Low cut 80 Hz to tidy a guitar, and High cut 8 kHz to tame a bright capture. On bass, start the Low cut near 30 to 40 Hz.

## Input level

Filter treats quiet and loud playing alike. What it removes still matters to the block after it: an amp, a fuzz or a compressor reacts to the level and the bass it receives.

Filter has no limiter. Resonance at 100 and Level at +12 dB can raise a corner by about 21 dB, so watch the output meter.

## Place in the chain

- **After the cabinet:** the usual place. It trims the finished tone, including fizz made by the amp.
- **Before drive or the amp:** a low cut here reduces the bass that gets clipped. It changes how the drive responds, which a cut after the amp cannot do.
- **Before delay or reverb:** the repeats and tail receive the trimmed sound.
- **After delay or reverb:** the cut covers the tails as well as the new notes. To cut only the tail, use the filters in Oxidal Echo or Oxidal Bloom.

## Mono, stereo, delay and scenes

- Stereo gives both sides the same cuts and keeps them separate.
- It reports no latency. A high Resonance rings briefly at the corner, and there is no other tail.
- Frequency, Resonance and Level glide with a 12 ms time constant. Switching a cut on or off, or changing its slope, crossfades in 10 ms.
- Scenes can change every control. Slopes are stepped, so a shared path switches them halfway through the scene fade. Filter's own crossfade covers that switch, and a test checks that it does not click.

## When to choose it

- **Choose it** for rumble, boom, fizz, or a thin telephone-like band made with both cuts.
- **Choose Oxidal Wah instead** for a peak that moves with playing or tempo.
- **Choose an equaliser instead** to lift or dip the middle of the sound. Filter can only cut from the ends and raise its corners.

## Checking a rig

| What the player notices              | Likely cause                             | Change first                         |
| ------------------------------------ | ---------------------------------------- | ------------------------------------ |
| Fizzy or harsh top                   | No high cut after the cabinet            | High cut, from about 8 kHz down      |
| Boomy or muddy low end               | Too much bass after the amp              | Low cut, from about 80 Hz up         |
| Loose, blurred distortion            | Too much bass going into the drive       | Low cut in a Filter before the drive |
| Dull sound                           | High cut is too low or steep             | High cut up, then a gentler slope    |
| Thin sound                           | Low cut is too high or steep             | Low cut down, then a gentler slope   |
| A ringing or honking note            | Resonance sits on a note                 | Resonance down                       |
| Resonance does nothing               | The slope is 6 dB/oct, or the cut is off | Slope to 12 dB/oct                   |
| Output clips after turning up Filter | Level and Resonance add up               | Level down                           |

## Limits

- The tests use sines at 44.1, 48 and 96 kHz. This page has no record of a listening check or a hardware measurement.
- It has no bands in the middle and no separate Resonance for each cut.

## Technical details

- **Bundle:** `oxidal-filter.lv2`; binary `oxidal_filter.so`.
- **URIs:** `urn:oxidal:plugin:filter#mono` and `#stereo`.
- **Source:** `crates/oxidal-filter`; original code and no third-party DSP.
- **References:** `crates/oxidal-filter/REFERENCES.md`.

```sh
cargo test -p oxidal-filter
cargo run --release -p oxidal-filter --example filter_bench
```
