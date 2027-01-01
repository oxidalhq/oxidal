<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# Oxidal's own effects

Use the control names below in `set`. Modes can be given by name, such as `"mode": "Tape"`. Every effect comes as `#mono` and `#stereo`; use `urn:oxidal:plugin:<name>#stereo` unless there is a reason not to. The device may hold hundreds of other LV2 effects: `find_gear` with kind `effect` lists them with their own controls. Take what another maker's plug-in does from its own description, and never invent one.

The starting settings are suggestions, not measurements, unless the row says so.

| Effect       | Use it for                                               | Main controls                                                                                                                    | Place                                                            |
| ------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `fuzz`       | Fuzz with adjustable drive                               | `drive` `tone` `mix` 0–100, `level` −24 to 6 dB                                                                                  | Before the amp                                                   |
| `wah`        | Wah that opens as you pick, rocks by itself or stays put | `movement` Pedal, Touch or Sweep, `voice` Classic or Vocal, `position` `resonance` `mix` 0–100, `depth` -100 to 100              | Before the amp                                                   |
| `swell`      | Volume swells without a pedal                            | `threshold` −70 to −10 dB, `time` 20–4000 ms, `release`, `mix`                                                                   | Before the amp, or before delay                                  |
| `sustain`    | Notes that keep singing                                  | `on`, `mode` Normal, Harmonic or Mix, `drive`, `bloom` ms, `level`, `dry`                                                        | Before drive and the amp                                         |
| `pitch`      | Transpose and harmonies                                  | `semitones` −24 to 24, `mix` 0–1, `window`                                                                                       | Before the amp. It adds latency.                                 |
| `filter`     | Remove rumble and fizz                                   | `low_cut` 20–2000 Hz, `high_cut` 40–20000 Hz, slopes, `resonance`, `level`                                                       | After the cabinet                                                |
| `gate`       | Less hiss between notes                                  | `threshold` −90 to 0 dB, `depth` 0–90 dB, `hold` 0–500 ms, `release` 5–2000 ms                                                   | Before the drive and amp, after Hum                              |
| `compressor` | Even out playing, longer notes                           | `amount` `mix` 0–100, `ratio` 1.5–20, `attack` 0.5–100 ms, `release` 30–1000 ms, `level` −24 to 12 dB                            | Before drive and the amp, after a gate                           |
| `eq`         | Raise or lower part of the sound                         | `low` `low_mid` `high_mid` `high` −15 to 15 dB, each with a `…_freq` in Hz, `width` Narrow, Normal or Wide, `level` −24 to 12 dB | After the cabinet, or before a drive                             |
| `overdrive`  | Light dirt that follows picking, or a boost              | `drive` `tone` `body` 0–100, `level` −24 to 12 dB                                                                                | Before the amp                                                   |
| `hum`        | Mains hum, also under notes                              | `mains` Auto, 50 Hz or 60 Hz, `amount` 0–100, `harmonics` 1–32, `threshold` −90 to −20 dB                                        | First, before any gate                                           |
| `motion`     | Chorus, phaser, tremolo and more                         | `mode`, `rate` 0.05–12 Hz, `depth`, `feedback`, `stereo` 0–180, `mix`                                                            | Phaser and vibe before the amp; chorus, rotary and tremolo after |
| `echo`       | Delay                                                    | `mode`, `time` 20–4000 ms, `feedback` 0–110, `tone`, `mod`, `age`, `width`, `mix`                                                | After the cabinet                                                |
| `bloom`      | Reverb                                                   | `mode`, `decay` 0.1–60 s, `predelay`, `size`, `tone`, `lowcut`, `mix`                                                            | Last                                                             |
| `hold`       | Freeze a chord and play over it                          | `hold`, `attack`, `release` ms, `level` dB, `dry`, `focus`                                                                       | Before other effects, or last with `focus` 0                     |
| `moment`     | Micro-loops and textures                                 | `loopmode` Tape, Stretch or Touch, `wetmode` Smear, Delay or Slip, `clock`, `length`, `mix`                                      | After the cabinet                                                |

## Modes

- **Echo:** Digital, Tape, Heads, Bucket, Reverse, Duck, Filter, Ping. Above 100 the repeats do not die, but settle at a steady level.
- **Bloom:** Room, Hall, Plate, Spring, Cloud, Bloom, Shimmer, Nonlinear.
- **Fuzz:** Classic is the first voice and is loud. Full is smoother on high notes, holds its loudness as `drive` changes, and has `bias`: high values cut off quiet notes. Use Full for a new preset.
- **Wah:** Pedal holds Position. Touch opens from Position as the player picks. Sweep rocks from Position at `rate`, or in time with `sync`. Without a pedal, use Touch or Sweep. Set `movement` and `voice` once for the preset and turn `mix` up in the wah scene. Vocal is the stronger voice; start at position 28, resonance 45, depth 55, sensitivity 60, attack 15, release 250.
- **Motion:** Chorus, Flanger, Phaser, Vibe, Rotary, Tremolo, Harmonic, Vibrato, Ring.

## Starting settings

| Sound                 | Settings                                                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Slapback              | Echo Tape, `time` 110, `feedback` 8, `mix` 22                                                                                                |
| Lead delay            | Echo Tape, `time` 380, `feedback` 28, `tone` 45, `mix` 18                                                                                    |
| Dotted eighth         | Echo Digital, `sync` 1, `bpm` of the song, `division` "1/8 dotted", `mix` 30                                                                 |
| Delay out of the way  | Echo Duck, `mod` 60, `mix` 28                                                                                                                |
| Small natural space   | Bloom Room, `decay` 0.8, `mix` 12                                                                                                            |
| Under a clean amp     | Bloom Plate, `decay` 1.8, `mix` 14                                                                                                           |
| Surf and country      | Bloom Spring, `decay` 2.2, `mix` 22                                                                                                          |
| Ambient pad           | Bloom Cloud or Shimmer, `decay` 8, `mix` 45, `lowcut` 200                                                                                    |
| Slow tremolo          | Motion Tremolo, `rate` 4, `depth` 45, `mix` 100                                                                                              |
| Gentle chorus         | Motion Chorus, `rate` 0.6, `depth` 35, `mix` 35                                                                                              |
| Tame a bright capture | Filter, `high_cut` 8000, `low_cut` 80                                                                                                        |
| Tight high gain stops | Gate before the amp, `threshold` -60, `depth` 50, `hold` 20, `release` 80. Hiss still there: `threshold` -56. Measured with recorded guitar. |
| Even clean picking    | Compressor before the amp, `amount` 60, `ratio` 3, `attack` 20, `release` 80. Measured with recorded guitar.                                 |

Milliseconds for a quarter note are 60000 divided by the BPM. A dotted eighth is three quarters of that.
