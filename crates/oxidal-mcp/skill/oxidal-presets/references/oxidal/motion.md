<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Motion (LV2)

Oxidal's own modulation effect: nine effects behind one Mode control and one set of knobs. Safe Rust (REFERENCES.md).

- **Plugins:** `urn:oxidal:plugin:motion#mono`, `urn:oxidal:plugin:motion#stereo`.
- **Bundle:** `oxidal-motion.lv2`, one binary `oxidal_motion.so`; shared layout, ports 0–11; latency 0.

## Controls

| Control  | Symbol     | Range            | Default | What it does                                     |
| -------- | ---------- | ---------------- | ------- | ------------------------------------------------ |
| Mode     | `mode`     | 0–8 (see Modes)  | Chorus  | Picks the effect; 40 ms crossfade                |
| Rate     | `rate`     | 0.05–12 Hz       | 0.8 Hz  | Speed, log (Ring: carrier 20 Hz–2 kHz)           |
| Sync     | `sync`     | off/on           | off     | Speed from Tempo and Division (not Ring)         |
| Tempo    | `bpm`      | 40–240 BPM       | 120     | Tempo for Sync; a plain control                  |
| Division | `division` | 0–12 (see below) | 1/4     | Length of one sweep with Sync                    |
| Depth    | `depth`    | 0–100%           | 50%     | How far the effect moves (see Depth)             |
| Feedback | `feedback` | −100…100%        | 0%      | Ringing; negative hollow (Flanger, Phaser, Vibe) |
| Tone     | `tone`     | 0–100%           | 50%     | Brightness or position (not Tremolo)             |
| Shape    | `shape`    | A, B, C (0–2)    | A       | Variant per mode; the rig names it for the mode  |
| Stereo   | `stereo`   | 0–180°           | 90°     | Right lead over left (stereo only)               |
| Fast     | `fast`     | off/on           | off     | Slow/fast rotors (Rotary only)                   |
| Mix      | `mix`      | 0–100%           | 50%     | 0 is bit-exact dry                               |

Division (shared with Echo): 4 bars, 2 bars, 1 bar, 1/2 dotted, 1/2, 1/4 dotted, 1/4, 1/8 dotted, 1/4 triplet, 1/8, 1/8 triplet, 1/16, 1/16 triplet.

## Modes

| Mode     | Value | What it is                            | Shape A / B / C                             | Tone                      | Depth 100                            |
| -------- | ----- | ------------------------------------- | ------------------------------------------- | ------------------------- | ------------------------------------ |
| Chorus   | 0     | Detuned copies                        | Two voices / ensemble / shimmering ensemble | Copies, 3–20 kHz          | 4 ms sweep, up to 43 cents           |
| Flanger  | 1     | Short moving delay: comb sweep        | Classic / through-zero / inverted           | Delay brightness          | Fixed 1.7 ms comb to 0.3–10 ms sweep |
| Phaser   | 2     | Swept all-pass stages: moving notches | Four / six / eight stages                   | Sweep centre, 300–1500 Hz | Two octaves each way                 |
| Vibe     | 3     | Lamp-and-photocell phase stages       | Lamp / heavy lamp / even                    | Sweep centre, 120–720 Hz  | 20:1 sweep                           |
| Rotary   | 4     | Rotating horn and drum                | Both / horn only / brake                    | Horn brightness           | 50 natural; 100 doubles swing        |
| Tremolo  | 5     | Volume moved up and down              | Sine / triangle / rounded square            | —                         | Silence at cycle bottom              |
| Harmonic | 6     | Lows and highs swell alternately      | Sine / triangle / rounded square            | Split, 250–2000 Hz        | Lows and highs fully swapped         |
| Vibrato  | 7     | Pitch moved up and down, no dry       | Sine / triangle / drifting sine             | Brightness                | 60 cents each way                    |
| Ring     | 8     | Signal times a tone                   | Sine / square / octave-up                   | Brightness                | 0 plain, 100 ring only               |

## How the controls work together

- **Mix has two meanings.** Chorus, Flanger A, Phaser and Vibe blend a moving copy with the dry sound, and notches are deepest at 50. At 100 only the copy is left: Phaser and Vibe then move the pitch and have no notches.
- **The other sounds replace the signal** and are complete from Mix 50 up. Below 50 some dry sound is mixed in.
- **Rate limits Depth.** Above 1 Hz, Chorus sweeps less, so the pitch bends by at most about 43 cents. Vibrato reaches less than 60 cents below about 1 Hz.
- **Ring ignores Sync.** Its Rate is the pitch of a tone; the default 0.8 gives about 200 Hz. Set `rate` yourself.
- **Tremolo has make-up gain,** so the average level stays near the dry sound. Calculated from the code, a sine peaks about 2 dB over the dry sound at Depth 50 and 4 dB at 100.

## Signal flow

```mermaid
flowchart LR
  In --> Send[Mix send, input limit]
  Osc[Oscillators and controls] --> A
  Osc --> B
  Send --> A[Slot A: voice, wet + dry]
  Send --> B[Slot B: voice, wet + dry]
  In -->|dry gain| A
  In -->|dry gain| B
  A --> XF[40 ms crossfade]
  B --> XF
  XF --> Out
```

## How it works

- One oscillator for all modes: Mode changes keep the pulse; rate glides in 60 ms.
- Slow values update every 16 samples (32 above 50 kHz); controls smoothed 30 ms.
- Cubic delay interpolation; feedback loops have a 20 Hz high-pass and soft limiter.
- Mode or Shape change: second slot starts empty, input opens over 5 ms, 40 ms raised-cosine crossfade.
- Mix: Chorus, Flanger A, Phaser, Vibe blend; other modes fully on from 50 up.
- Vibe: lamp lag (rises faster than it falls) and steep photocell conductance.
- Rotary: drum at 86% of horn; Fast aims at 8x (max 16 turns/s); horn lags about 1 s, drum 3.5–4.5 s.

## Input level and place in the chain

- Input level does not change the character, except where high Feedback reaches the soft limiter in its loop.
- **Before a distorting amp,** Tremolo changes how hard the amp is driven, and distortion adds new harmonics over the notches of a phaser.
- **After the cabinet,** Motion moves the finished sound. Put stereo movement here, because a mono block later removes it.
- **Before Echo or Bloom,** repeats and tails carry the movement. After them, Motion moves the tails too.
- **Usual choice:** Phaser and Vibe before the amp; Chorus, Rotary and Tremolo after the cabinet.

## Stereo, latency, tails and scenes

- No added latency. In Flanger B and C all the sound is 2.5 ms late, so blending it with a parallel dry path makes another comb filter.
- Modes treat each side by itself, except **Rotary, which adds left and right first** and then makes its own stereo picture.
- Stereo 180 moves the sides opposite ways; in Tremolo that is a pan. In the mono plugin Stereo does nothing.
- There is no tail, apart from a short ring with high Feedback.
- **A scene changes Mode or Shape:** Motion crossfades inside itself and the pulse goes on. Tests find no click, so one Motion is enough.
- **A scene changes Fast:** the rotors take seconds to reach the new speed.

## When to choose it

Choose Motion for movement, width, tremolo or a rotating speaker. For a filter that follows the picking use Wah. For repeats with a little movement use Echo with Mod. For a fixed tone change use Filter. For a steady second pitch use Pitch.

## Checking a rig

| What the player notices    | Likely cause                    | Change first                      |
| -------------------------- | ------------------------------- | --------------------------------- |
| Phaser sounds like vibrato | Mix near 100                    | `mix` to 50                       |
| Effect hardly there        | Low Mix or Depth                | `mix` to 50, then `depth` up      |
| Out of tune                | Chorus or Vibrato bends too far | `depth` down, then `rate`         |
| Strange fixed tone         | Ring: Rate is its pitch         | Set `rate`, then `depth` down     |
| Tremolo out of time        | Sync off, or wrong Tempo        | `sync` on, set `bpm`              |
| Amp distorts in pulses     | Tremolo is before the amp       | Move it after the cabinet         |
| Wide sound became narrow   | Rotary sums the sides           | Put Rotary before the wide effect |
| Ringing                    | Feedback near −100 or 100       | `feedback` toward 0               |
| Rotary does not turn       | Shape C with Fast off           | `fast` on, or Shape A             |

## Limits

- Models from published descriptions: ideal vibe all-passes, no rotary cabinet resonance or overdrive, no chorus noise.
- Ring is not a frequency shifter; square shapes and Ring B, C are not band-limited.
- Through-zero flanger delays its effect copy by 2.5 ms.
- Sync follows Tempo, not a clock.
- A parked rotor colours level by up to about 3 dB.
- Tested with generated sounds. Presets with Motion ran in the Raspberry Pi timing tests, which do not judge sound. No listening test is recorded here.

## Realtime

- No lookahead or latency.
- Memory (about 130 kB at 96 kHz) allocated at creation; processing only computes.
- No panic path: any control, sample or block length accepted.

## Build, test and qualify

```sh
cargo test -p oxidal-motion
cargo build --release -p oxidal-motion
cargo run --release -p oxidal-motion --example motion_bench
oxidal-plugin-check --bundle oxidal-motion.lv2/ --sample-rate 48000 --frames 48
```

Tests cover every mode and shape (silence, bounds, block-size independence, bit-exact dry, click-free changes), per-mode timing figures and the control table against `lv2/motion.ttl`. The harness (LV2 host) should report both plugins `usable` with `latency_frames` 0.
