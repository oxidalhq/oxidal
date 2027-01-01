<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Bloom (LV2)

Oxidal's own reverb: eight voices behind one Mode control, original safe Rust (REFERENCES.md).

- **Plugins:** `urn:oxidal:plugin:bloom#mono`, `urn:oxidal:plugin:bloom#stereo`.
- **Bundle:** `oxidal-bloom.lv2`, one binary `oxidal_bloom.so`; shared control layout; latency 0.

## Controls

| Control          | Symbol     | Range       | Default   | What it does                                       |
| ---------------- | ---------- | ----------- | --------- | -------------------------------------------------- |
| Mode             | `mode`     | 0–7 (names) | Hall      | The voice                                          |
| Decay            | `decay`    | 0.1–60 s    | 2.5 s     | Time to fall 60 dB, log (Nonlinear: 0.1–1.2 s)     |
| Pre-delay        | `predelay` | 0–250 ms    | 10 ms     | Delay before the reverb                            |
| Size             | `size`     | 0–100%      | 50%       | Echo spacing (Nonlinear: echo blur)                |
| Tone             | `tone`     | 0–100%      | 60%       | Lower: highs die sooner; 100 no damping            |
| Low cut          | `lowcut`   | 20–1000 Hz  | 100 Hz    | Bass kept out of the reverb, log                   |
| Mod              | `mod`      | 0–100%      | 30%       | Tail modulation depth (not Nonlinear)              |
| Mod speed        | `speed`    | 0–100%      | 50%       | Half to twice the mode's modulation rate           |
| Shimmer          | `shimmer`  | 0–100%      | 50%       | Share of tail shifted per pass (Shimmer only)      |
| Shimmer interval | `interval` | 0–2 (names) | Octave up | Octave up, Fifth up, Octave down (Shimmer only)    |
| Shape            | `shape`    | 0–2 (names) | Gate      | Gate, Reverse, Swell (Nonlinear only)              |
| Build            | `build`    | 0.1–5 s     | 1 s       | Swell time, log (Bloom only)                       |
| Mix              | `mix`      | 0–100%      | 30%       | 0 dry, 100 reverb only; lowered, the tail rings on |
| Freeze           | `freeze`   | off / on    | off       | Holds the tail and closes the input                |

## Modes

| Mode      | Value | What you hear                      | Built from                                    |
| --------- | ----- | ---------------------------------- | --------------------------------------------- |
| Room      | 0     | Small room, clear early reflection | Network, short lines, six early taps a side   |
| Hall      | 1     | Large hall, even tail              | Network, long lines, gentle modulation        |
| Plate     | 2     | Dense, bright plate                | Figure-of-eight tank of all-passes and delays |
| Spring    | 3     | Drip and chirp of a spring         | Two loops, each 64 dispersive all-passes      |
| Cloud     | 4     | Huge, slow, blurred wash           | Network, long diffusers, deep slow modulation |
| Bloom     | 5     | Tail swelling after the note       | Network; input half feeds heard half slowly   |
| Shimmer   | 6     | Octave or fifth rising in the tail | Network with two pitch shifters in the loop   |
| Nonlinear | 7     | Gated, reversed or swelling burst  | One delay, 32 shaped taps a side              |

## How the controls work together

- **Mix is an equal-power blend.** At 30 the dry sound is 1 dB down and the send 7 dB down. At 50 both are 3 dB down. At 100 the dry sound is gone.
- **Mix turns down the send, not the tail.** A sounding or frozen tail keeps its level when Mix falls.
- **Decay and Tone:** at the default Tone, highs in the network modes last about two thirds of Decay. Lower Tone shortens them more.
- **Low cut** acts on the way in. Try 200 Hz or more when long tails fill up the lows.
- **Build needs Decay.** Calculated from the code, Build 1 s peaks after about 0.17 s at Decay 2.5 s, and after 0.74 s at Decay 15 s.
- **Shimmer** higher gives more shifted sound and a shorter tail.

## Signal flow

```mermaid
flowchart LR
  In --> Send[Mix send, low cut]
  Send --> Pre[Pre-delay]
  Pre --> Gate[Freeze gate]
  Gate --> Eng[Mode engine: network, plate, spring or nonlinear]
  Eng --> Lim[Soft limiter]
  Lim --> Sum
  In --> Dry[Dry gain]
  Dry --> Sum[Dry + wet]
  Sum --> Out
```

## How it works

- Network modes: 8 prime-length delay lines, energy-keeping feedback matrix, per-line loss set from length and Decay.
- Tone is a per-line shelf; Size rescales lines by crossfade (40 ms).
- Bloom: energy seeps from the input half to the heard half at a rate set by Build.
- Shimmer: two delay-line pitch shifters in the loop, working below 6.5 kHz.
- Plate: Dattorro (1997). Spring: dispersive loops, Välimäki, Parker and Abel (2010).
- Mode change: network modes morph; to or from Plate, Spring or Nonlinear the input moves over in about 50 ms and the old tail rings out.
- Freeze: over about 100 ms loop gains go to one, modulation stops, input closes. In tests Hall stayed within 1 dB for 60 s, the other modes for 6 s.
- Mix scales only the send, so the tail survives a dry scene; Mix 0 with no tail is bit-exact dry.

## Input level and place in the chain

- Playing harder gives a louder reverb, not a different one.
- **Usual place:** last, after the cabinet and Echo.
- **Before a distorting amp or drive,** the tail distorts with the guitar.
- **Before Echo,** each repeat carries a whole tail. After Echo, the repeats get the reverb.
- **A second Bloom on the same path** makes a reverb of the reverb. Use one, or two parallel paths.
- **A gate** goes before Bloom. After it, the gate cuts the tail.

## Stereo, latency, tails and scenes

- No added latency.
- The network modes keep the sides apart as they enter. Plate, Spring, Nonlinear and the early reflections use the sum of both. Every mode gives a wide output, also from a mono input.
- The mono plugin has one output, so it has no width.
- **A scene changes Mode:** among Room, Hall, Cloud, Bloom and Shimmer the sounding tail changes with it. To or from the other three, the old tail rings out beside the new one. Tests find no click, so one Bloom is enough.
- **A scene changes Decay:** the tail that is sounding changes too.
- **A scene turns the block off:** the tail fades with the scene fade. Bloom still hears the guitar, so turning it on soon after can bring back a recent tail. For a natural ending, set `mix` to 0 instead.

## When to choose it

Choose Bloom for a space or a long wash, and Freeze to hold a tail. For repeats that can be counted use Echo. For one chord held by a switch use Hold. For notes without pick attack put Swell before Bloom.

## Checking a rig

| What the player notices      | Likely cause                          | Change first                         |
| ---------------------------- | ------------------------------------- | ------------------------------------ |
| Washed out                   | Too much Mix or Decay                 | `mix` down, then `decay`             |
| Muddy lows                   | Bass rings in the tail                | `lowcut` to 200                      |
| Pick attack covered          | Reverb starts at once                 | `predelay` to 30 or more             |
| Bright or hissy tail         | Highs ring long, or noise goes in     | `tone` down, or a gate before Bloom  |
| No swell in Bloom mode       | Decay too short for Build             | `decay` up, then `build`             |
| Reverb distorts              | Bloom is before the amp               | Move it after the cabinet            |
| Tail stops at a scene change | Block off, or its path silenced       | `mix` to 0, or Bloom after the paths |
| Tail never ends              | Freeze on, or very long Decay         | `freeze` off, then `decay` down      |
| Narrow reverb                | Mono plugin, or a mono block after it | Stereo plugin, last in the chain     |

## Limits

- Bloom's swell cannot outlast the tail.
- High Shimmer shortens long decays; the result is a flutter, not clean transposition.
- Spring models only below 4.0 kHz (3.7 kHz at 44.1 kHz), so it is darker than a real tank.
- A frozen tail does not move; Nonlinear Freeze repeats the last shape.
- An engine left by a Mode change rings out (at most 6 s), is not held by Freeze, and adds its own processing cost until it ends.
- Full-band Decay at default Tone reads about a fifth short; the wet signal soft-limits 24 dB above full scale.
- Tested with generated sounds. Presets with Bloom ran in the Raspberry Pi timing tests, which do not judge sound. No listening test is recorded here.

## Realtime

- All memory allocated at creation: about 1.2 MB at 48 kHz, 2.3 MB at 96 kHz.
- Processing only computes; idle engines sleep, silence in gives exact silence out.
- No panic path: masked or checked indexing, every control clamped.

## Build, test and qualify

```sh
cargo test -p oxidal-bloom
cargo test --release -p oxidal-bloom -- --ignored
cargo run --release -p oxidal-bloom --example bloom_bench
oxidal-plugin-check --bundle oxidal-bloom.lv2/ --sample-rate 48000 --frames 48
```

Tests cover every mode (silence, bounds, block-size independence, bit-exact dry at Mix 0), click-free control sweeps, stereo balance, Decay accuracy at 44.1, 48 and 96 kHz, Freeze stability, and the control table against `lv2/bloom.ttl`. The harness (LV2 host) should report both plugins `usable` with `latency_frames` 0.
