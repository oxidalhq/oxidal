<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Every effect in Oxidal's own presets

These 47 LV2 effects appear in Oxidal's 331 presets, most used first. The last numbers show what the presets really set: a low, a middle and a high value. Start from the middle one.

## Oxidal Bloom (Stereo)

`urn:oxidal:plugin:bloom#stereo` · Reverb · stereo · in 186 presets, such as All-Night Atlas, Four-Circuit Studio, Clean Constellation, Classic Gain Board, Heavy Quadrant, Ambient Choir.

Stereo Bloom: the reverb spreads a mono or stereo input into a wide stereo field. Mode, Decay, Pre-delay, Size, Tone, Low cut, Mod, Mod speed, Shimmer, Shimmer interval, Shape, Build, Mix and Freeze work as in the mono plugin. No latency.

| Control    | Name             | Range         | Usual | In Oxidal presets (low, middle, high) | Choices                                                                     |
| ---------- | ---------------- | ------------- | ----- | ------------------------------------- | --------------------------------------------------------------------------- |
| `mode`     | Mode             | 0 to 7        | 1     | 0, 1, 4                               | 0 Room, 1 Hall, 2 Plate, 3 Spring, 4 Cloud, 5 Bloom, 6 Shimmer, 7 Nonlinear |
| `decay`    | Decay            | 0.1 to 60 s   | 2.5   | 0.8, 1.6, 8                           |                                                                             |
| `predelay` | Pre-delay        | 0 to 250 ms   | 10    | 20, 60, 80                            |                                                                             |
| `size`     | Size             | 0 to 100 %    | 50    | 25, 25, 25                            |                                                                             |
| `tone`     | Tone             | 0 to 100 %    | 60    | 25, 45, 70                            |                                                                             |
| `lowcut`   | Low cut          | 20 to 1000 Hz | 100   | 250, 250, 250                         |                                                                             |
| `mod`      | Mod              | 0 to 100 %    | 30    |                                       |                                                                             |
| `speed`    | Mod speed        | 0 to 100 %    | 50    |                                       |                                                                             |
| `shimmer`  | Shimmer          | 0 to 100 %    | 50    | 30, 55, 55                            |                                                                             |
| `interval` | Shimmer interval | 0 to 2        | 0     | 1, 1, 1                               | 0 Octave up, 1 Fifth up, 2 Octave down                                      |
| `shape`    | Shape            | 0 to 2        | 0     | 0, 0, 1                               | 0 Gate, 1 Reverse, 2 Swell                                                  |
| `build`    | Build            | 0.1 to 5 s    | 1     | 1.5, 2, 2                             |                                                                             |
| `mix`      | Mix              | 0 to 100 %    | 30    | 8, 15, 40                             |                                                                             |
| `freeze`   | Freeze           | 0 to 1        | 0     | 0, 0, 0                               |                                                                             |

## Oxidal Echo (Stereo)

`urn:oxidal:plugin:echo#stereo` · Delay · stereo · in 130 presets, such as All-Night Atlas, Four-Circuit Studio, Clean Constellation, Classic Gain Board, Heavy Quadrant, Ambient Choir.

Stereo Echo: each side has its own delay memory. Width spreads the repeats, from mono at 0 to wide at 100: the right repeat trails the left by a few milliseconds, modulation runs out of step, heads sit across the image, and in Ping the repeats alternate left and right. All other controls work as in the mono plugin. No latency.

| Control    | Name     | Range         | Usual | In Oxidal presets (low, middle, high) | Choices                                                                                                                                             |
| ---------- | -------- | ------------- | ----- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`     | Mode     | 0 to 7        | 0     | 0, 0, 5                               | 0 Digital, 1 Tape, 2 Heads, 3 Bucket, 4 Reverse, 5 Duck, 6 Filter, 7 Ping                                                                           |
| `time`     | Time     | 20 to 4000 ms | 380   | 140, 380, 520                         |                                                                                                                                                     |
| `sync`     | Sync     | 0 to 1        | 0     | 1, 1, 1                               |                                                                                                                                                     |
| `bpm`      | BPM      | 40 to 240 BPM | 120   | 120, 120, 120                         |                                                                                                                                                     |
| `division` | Division | 0 to 12       | 6     | 6, 7, 7                               | 0 4 bars, 1 2 bars, 2 1 bar, 3 1/2 dotted, 4 1/2, 5 1/4 dotted, 6 1/4, 7 1/8 dotted, 8 1/4 triplet, 9 1/8, 10 1/8 triplet, 11 1/16, 12 1/16 triplet |
| `feedback` | Feedback | 0 to 110 %    | 35    | 14, 28, 45                            |                                                                                                                                                     |
| `tone`     | Tone     | 0 to 100 %    | 50    | 30, 40, 40                            |                                                                                                                                                     |
| `mod`      | Mod      | 0 to 100 %    | 20    | 40, 60, 70                            |                                                                                                                                                     |
| `age`      | Age      | 0 to 100 %    | 30    | 30, 40, 80                            |                                                                                                                                                     |
| `heads`    | Heads    | 0 to 14       | 14    | 0, 14, 14                             | 0 1, 1 2, 2 3, 3 4, 4 1+2, 5 1+3, 6 1+4, 7 2+3, 8 2+4, 9 3+4, 10 1+2+3, 11 1+2+4, 12 1+3+4, 13 2+3+4, 14 All                                        |
| `spacing`  | Spacing  | 0 to 100 %    | 0     | 100, 100, 100                         |                                                                                                                                                     |
| `width`    | Width    | 0 to 100 %    | 50    | 75, 100, 100                          |                                                                                                                                                     |
| `mix`      | Mix      | 0 to 100 %    | 20    | 0, 16, 30                             |                                                                                                                                                     |
| `hold`     | Hold     | 0 to 1        | 0     | 0, 0, 0                               |                                                                                                                                                     |

## Oxidal Motion (Stereo)

`urn:oxidal:plugin:motion#stereo` · Modulator · stereo · in 93 presets, such as All-Night Atlas, Four-Circuit Studio, Clean Constellation, Classic Gain Board, Heavy Quadrant, Ambient Choir.

Stereo Motion: the nine modulation effects of the mono plugin with one oscillator for each side. Stereo sets how far apart the two sides move, from together (0) to opposite (180 degrees), which gives width even from a mono input; in Rotary it is the angle between two microphones around one cabinet. Every other control works as in the mono plugin. No latency.

| Control    | Name          | Range         | Usual | In Oxidal presets (low, middle, high) | Choices                                                                                                                                             |
| ---------- | ------------- | ------------- | ----- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`     | Mode          | 0 to 8        | 0     | 0, 0, 5                               | 0 Chorus, 1 Flanger, 2 Phaser, 3 Vibe, 4 Rotary, 5 Tremolo, 6 Harmonic, 7 Vibrato, 8 Ring                                                           |
| `rate`     | Rate          | 0.05 to 12 Hz | 0.8   | 0.3, 0.7, 4.5                         |                                                                                                                                                     |
| `sync`     | Sync to tempo | 0 to 1        | 0     |                                       |                                                                                                                                                     |
| `bpm`      | Tempo         | 40 to 240 BPM | 120   |                                       |                                                                                                                                                     |
| `division` | Division      | 0 to 12       | 6     |                                       | 0 4 bars, 1 2 bars, 2 1 bar, 3 1/2 dotted, 4 1/2, 5 1/4 dotted, 6 1/4, 7 1/8 dotted, 8 1/4 triplet, 9 1/8, 10 1/8 triplet, 11 1/16, 12 1/16 triplet |
| `depth`    | Depth         | 0 to 100 %    | 50    | 30, 45, 70                            |                                                                                                                                                     |
| `feedback` | Feedback      | -100 to 100 % | 0     | 30, 40, 55                            |                                                                                                                                                     |
| `tone`     | Tone          | 0 to 100 %    | 50    | 35, 35, 35                            |                                                                                                                                                     |
| `shape`    | Shape         | 0 to 2        | 0     | 0, 1, 2                               | 0 A, 1 B, 2 C                                                                                                                                       |
| `stereo`   | Stereo        | 0 to 180 deg  | 90    |                                       |                                                                                                                                                     |
| `fast`     | Fast          | 0 to 1        | 0     | 0, 0, 1                               |                                                                                                                                                     |
| `mix`      | Mix           | 0 to 100 %    | 50    | 0, 24, 100                            |                                                                                                                                                     |

## Oxidal Pitch (Stereo)

`urn:oxidal:plugin:pitch#stereo` · Pitch Shifter · stereo · in 70 presets, such as Glass Atrium, Low Lantern, Two Rooms, Three Skies, Round Floor, Studio Glass.

Shared stereo control/tap, separate channel rings. Input Left or Right duplicates that source before pitch; Stereo preserves both channels. Same controls and sample-rate limits as the mono variant. Serial pitch latencies add; inverse shifts do not promise exact recovery.

| Control      | Name                 | Range            | Usual | In Oxidal presets (low, middle, high) | Choices                            |
| ------------ | -------------------- | ---------------- | ----- | ------------------------------------- | ---------------------------------- |
| `enabled`    | Enabled              | 0 to 1           | 1     |                                       |                                    |
| `semitones`  | Semitones            | -24 to 24 semi   | 0     | -12, -0.1, 12                         |                                    |
| `step`       | Step                 | 0 to 1           | 1     | 0, 0, 0                               |                                    |
| `tonality`   | Tonality (top = off) | 1000 to 20000 Hz | 20000 |                                       |                                    |
| `window`     | Buffer               | 0 to 3           | 1     | 1, 1, 1                               | 0 20 ms, 1 30 ms, 2 40 ms, 3 60 ms |
| `input_mode` | Input                | 0 to 2           | 0     | 0, 0, 0                               | 0 Stereo, 1 Left, 2 Right          |
| `mix`        | Pitch mix            | 0 to 1           | 1     | 1, 1, 1                               |                                    |

## Invada High Pass Filter (stereo)

`http://invadarecords.com/plugins/lv2/filter/hpf/stereo` · Highpass · stereo · in 63 presets, such as Low Lantern, Broken Radio, Offbeat, Chicken Scratch, Envelope Bass, Round Floor.

| Control  | Name      | Range       | Usual | In Oxidal presets (low, middle, high) | Choices |
| -------- | --------- | ----------- | ----- | ------------------------------------- | ------- |
| `bypass` | Bypass    | 0 to 1      | 0     |                                       |         |
| `freq`   | Frequency | 20 to 20000 | 1000  | 45, 90, 180                           |         |
| `gain`   | Gain      | 0 to 12     | 0     |                                       |         |
| `noClip` | Soft Clip | 0 to 1      | 0     |                                       |         |

## x42 Compressor Stereo

`http://gareus.org/oss/lv2/darc#stereo` · Compressor · stereo · in 62 presets, such as Slow Weather, Glass Atrium, Low Lantern, Soft Ruin, Two Rooms, Offbeat.

| Control     | Name         | Range          | Usual | In Oxidal presets (low, middle, high) | Choices |
| ----------- | ------------ | -------------- | ----- | ------------------------------------- | ------- |
| `enable`    | Enable       | 0 to 1         | 1     |                                       |         |
| `hold`      | Hold         | 0 to 1         | 0     |                                       |         |
| `inputgain` | Input Gain   | -10 to 30 dB   | 0     |                                       |         |
| `threshold` | Threshold    | -50 to -10 dB  | -30   | -34, -24, -22                         |         |
| `Ratio`     | Ratio        | 0 to 1         | 0     | 0.5, 0.5, 0.7                         | 1 Lim   |
| `attack`    | Attack Time  | 0.001 to 0.1 s | 0.01  | 0.004, 0.015, 0.02                    |         |
| `release`   | Release Time | 0.03 to 3 s    | 0.3   | 0.18, 0.25, 0.4                       |         |

## GxTubeScreamer

`http://guitarix.sourceforge.net/plugins/gxts9#ts9sim` · Distortion · mono · in 45 presets, such as Dust Road, Ducked Lead, Slow Burn, Swamp Tremolo, Gated Room, Feedback Garden.

Analog distortion emulation of the classic Ibanez TS-9

| Control     | Name   | Range       | Usual | In Oxidal presets (low, middle, high) | Choices |
| ----------- | ------ | ----------- | ----- | ------------------------------------- | ------- |
| `fslider0_` | Level  | -20 to 4    | -16   | -16, -12, -10                         |         |
| `fslider1_` | Tone   | 100 to 1000 | 400   | 500, 500, 500                         |         |
| `fslider2_` | Drive  | 0 to 1      | 0.5   | 0.15, 0.2, 0.55                       |         |
| `BYPASS`    | BYPASS | 0 to 1      | 1     |                                       |         |

## GxCompressor

`http://guitarix.sourceforge.net/plugins/gx_compressor#_compressor` · Compressor · mono · in 42 presets, such as Reed Circuit, Low Lantern, Pocket Wire, Offbeat, Chicken Scratch, Envelope Bass.

"Compression (or more technically Dynamic range compression) is a subtle effect primarily for electric guitar where the highest and lowest points of the sound wave are "limited". This boosts the volume of softer picked notes, while capping the louder ones, giving a more even level of volume. This is frequently used in country music, where fast clean passages can sound uneven unless artificially 'squashed'." Wikipedia *Unofficial documentation source: http://en.wikipedia.org/wiki/Compression_%28electric_guitar%29

| Control     | Name      | Range     | Usual | In Oxidal presets (low, middle, high) | Choices |
| ----------- | --------- | --------- | ----- | ------------------------------------- | ------- |
| `RATIO`     | RATIO     | 1 to 20   | 2     | 2.5, 2.5, 4                           |         |
| `KNEE`      | KNEE      | 0 to 20   | 3     |                                       |         |
| `THRESHOLD` | THRESHOLD | -96 to 10 | -20   | -26, -22, -22                         |         |
| `RELEASE`   | RELEASE   | 0 to 10   | 0.5   | 0.15, 0.15, 0.15                      |         |
| `ATTACK`    | ATTACK    | 0 to 1    | 0.002 | 0.005, 0.012, 0.012                   |         |
| `BYPASS`    | BYPASS    | 0 to 1    | 1     |                                       |         |

## MDA DubDelay

`http://drobilla.net/plugins/mda/DubDelay` · Delay · stereo · in 37 presets, such as Slow Weather, Reed Circuit, Dust Road, Offbeat, Slow Burn, Studio Glass.

| Control     | Name      | Range  | Usual | In Oxidal presets (low, middle, high) | Choices |
| ----------- | --------- | ------ | ----- | ------------------------------------- | ------- |
| `delay`     | Delay     | 0 to 1 | 0.5   | 0.23, 0.32, 0.45                      |         |
| `feedback`  | Feedback  | 0 to 1 | 0.7   | 0.3, 0.45, 0.55                       |         |
| `fb_tone`   | Fb Tone   | 0 to 1 | 0.4   | 0.25, 0.3, 0.3                        |         |
| `lfo_depth` | LFO Depth | 0 to 1 | 0     | 0, 0.03, 0.1                          |         |
| `lfo_rate`  | LFO Rate  | 0 to 1 | 0.5   | 0.3, 0.3, 0.3                         |         |
| `fx_mix`    | FX Mix    | 0 to 1 | 0.33  | 0.08, 0.3, 1                          |         |
| `output`    | Output    | 0 to 1 | 0.5   |                                       |         |

## Oxidal Sustain (Stereo)

`urn:oxidal:plugin:sustain#stereo` · Dynamics · stereo · in 37 presets, such as All-Night Atlas, Four-Circuit Studio, Clean Constellation, Classic Gain Board, Heavy Quadrant, Ambient Choir.

Stereo Sustain: it listens to both sides together, keeps the dry signal in stereo and adds the same sustained note to both sides. On, Mode, Harmonic, Drive, Bloom, Sensitivity, Tone, Level and Dry work as in the mono plugin. No latency.

| Control       | Name        | Range           | Usual | In Oxidal presets (low, middle, high) | Choices                                     |
| ------------- | ----------- | --------------- | ----- | ------------------------------------- | ------------------------------------------- |
| `on`          | On          | 0 to 1          | 1     | 0, 0, 1                               |                                             |
| `mode`        | Mode        | 0 to 2          | 0     | 0, 0, 2                               | 0 Normal, 1 Harmonic, 2 Mix                 |
| `harmonic`    | Harmonic    | 0 to 2          | 0     | 0, 0, 1                               | 0 Octave, 1 Octave and fifth, 2 Two octaves |
| `drive`       | Drive       | 0 to 100 %      | 65    | 40, 60, 80                            |                                             |
| `bloom`       | Bloom       | 100 to 10000 ms | 2000  | 1200, 2200, 2500                      |                                             |
| `sensitivity` | Sensitivity | 0 to 100 %      | 50    | 80, 80, 80                            |                                             |
| `tone`        | Tone        | 0 to 100 %      | 60    | 40, 55, 65                            |                                             |
| `level`       | Level       | -24 to 6 dB     | 0     |                                       |                                             |
| `dry`         | Dry         | 0 to 1          | 1     | 0, 0, 0                               |                                             |

## Dragonfly Early Reflections

`urn:dragonfly:early` · Reverb · stereo · in 31 presets, such as Pocket Wire, Broken Radio, Chicken Scratch, Warm Hour, Open Fields, Fuzz Furnace.

An early reflection reverb based on Freeverb3

| Control       | Name      | Range            | Usual | In Oxidal presets (low, middle, high) | Choices                                                                                                                             |
| ------------- | --------- | ---------------- | ----- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `dry_level`   | Dry Level | 0 to 100 %       | 80    | 100, 100, 100                         |                                                                                                                                     |
| `early_level` | Wet Level | 0 to 100 %       | 20    | 14, 22, 30                            |                                                                                                                                     |
| `program`     | Program   | 0 to 7           | 2     |                                       | 0 Abrupt Echo, 1 Backstage Pass, 2 Concert Venue, 3 Damaged Goods, 4 Elevator Pitch, 5 Floor Thirteen, 6 Garage Band, 7 Home Studio |
| `size`        | Size      | 10 to 60 m       | 20    | 10, 14, 14                            |                                                                                                                                     |
| `width`       | Width     | 50 to 150 %      | 100   |                                       |                                                                                                                                     |
| `low_cut`     | Low Cut   | 0 to 200 Hz      | 50    | 100, 100, 100                         |                                                                                                                                     |
| `high_cut`    | High Cut  | 1000 to 16000 Hz | 10000 | 6500, 6500, 6500                      |                                                                                                                                     |

## Invada Low Pass Filter (stereo)

`http://invadarecords.com/plugins/lv2/filter/lpf/stereo` · Lowpass · stereo · in 26 presets, such as Low Lantern, Broken Radio, Warm Hour, Fuzz Furnace, Grind Cellar, Cassette Porch.

| Control  | Name      | Range       | Usual | In Oxidal presets (low, middle, high) | Choices |
| -------- | --------- | ----------- | ----- | ------------------------------------- | ------- |
| `bypass` | Bypass    | 0 to 1      | 0     |                                       |         |
| `freq`   | Frequency | 20 to 20000 | 1000  | 900, 4000, 6800                       |         |
| `gain`   | Gain      | 0 to 12     | 0     |                                       |         |
| `noClip` | Soft Clip | 0 to 1      | 0     |                                       |         |

## GxReverb-Stereo

`http://guitarix.sourceforge.net/plugins/gx_reverb_stereo#_reverb_stereo` · Reverb · stereo · in 25 presets, such as Dust Road, Offbeat, Slow Burn, Porch Light, Swamp Tremolo, Clear Current.

"A Reverb simulates the component of sound that results from reflections from surrounding walls or objects. It is in effect a room simulator. Some people think it's just a delay effect with some filters, but it's way more complex than that." *Unofficial documentation source: http://audacity.sourceforge.net/manual-1.2/effects_reverb.html

| Control    | Name     | Range    | Usual | In Oxidal presets (low, middle, high) | Choices              |
| ---------- | -------- | -------- | ----- | ------------------------------------- | -------------------- |
| `dry_wet`  | Dry/Wet  | 0 to 100 | 50    | 12, 12, 28                            |                      |
| `lfo`      | LFO      | 0.2 to 5 | 0.2   |                                       |                      |
| `roomsize` | Roomsize | 0 to 1   | 0.5   | 0.35, 0.35, 0.7                       |                      |
| `damp`     | Damp     | 0 to 1   | 0.2   | 0.35, 0.55, 0.55                      |                      |
| `mode`     | Mode     | 0 to 1   | 0     |                                       | 0 linear, 1 pingpong |

## FOMP Chorus

`http://drobilla.net/plugins/fomp/cs_chorus2` · Chorus · mono · in 24 presets, such as Slow Weather, Pocket Wire, Studio Glass, Warm Hour, Open Fields, Tidal Bow.

Functionally identical to variant 1, but upsamples the input to the delay lines in an attempt to mitigate the errors produced by the linear interpolation at the output.

| Control      | Name            | Range          | Usual | In Oxidal presets (low, middle, high) | Choices |
| ------------ | --------------- | -------------- | ----- | ------------------------------------- | ------- |
| `delay`      | Delay           | 0 to 30 ms     | 1     | 12, 12, 12                            |         |
| `mod_freq_1` | Mod Frequency 1 | 0.003 to 10 ms | 0.25  | 0.23, 0.23, 0.23                      |         |
| `mod_amp_1`  | Mod Amplitude 1 | 0 to 10 ms     | 1     | 1.5, 1.5, 1.5                         |         |
| `mod_freq_2` | Mod Frequency 2 | 0.01 to 30 Hz  | 0.125 | 0.71, 0.71, 0.71                      |         |
| `mod_amp_2`  | Mod Amplitude 2 | 0 to 3 ms      | 0.5   | 0.4, 0.4, 0.4                         |         |

## Oxidal Swell (Stereo)

`urn:oxidal:plugin:swell#stereo` · Envelope · stereo · in 22 presets, such as Slow Weather, Glass Atrium, Soft Ruin, Three Skies, Open Fields, Tidal Bow.

Stereo Swell: one detector listens to both sides and both fade in together, so the stereo image is kept. Threshold, Sensitivity, Swell time, Release, Curve and Mix work as in the mono plugin. No latency.

| Control       | Name        | Range         | Usual | In Oxidal presets (low, middle, high) | Choices |
| ------------- | ----------- | ------------- | ----- | ------------------------------------- | ------- |
| `threshold`   | Threshold   | -70 to -10 dB | -45   | -45, -45, -45                         |         |
| `sensitivity` | Sensitivity | 0 to 100 %    | 50    | 55, 60, 60                            |         |
| `time`        | Swell time  | 20 to 4000 ms | 600   | 700, 1200, 2200                       |         |
| `release`     | Release     | 10 to 5000 ms | 300   | 500, 500, 700                         |         |
| `curve`       | Curve       | 0 to 100 %    | 50    | 60, 60, 60                            |         |
| `mix`         | Mix         | 0 to 100 %    | 100   | 100, 100, 100                         |         |

## Dragonfly Hall

`https://github.com/michaelwillis/dragonfly-reverb` · Reverb · stereo · in 22 presets, such as Slow Weather, Glass Atrium, Reed Circuit, Soft Ruin, Two Rooms, Ducked Lead.

A hall-style reverb

| Control       | Name        | Range            | Usual | In Oxidal presets (low, middle, high) | Choices |
| ------------- | ----------- | ---------------- | ----- | ------------------------------------- | ------- |
| `dry_level`   | Dry Level   | 0 to 100 %       | 80    | 70, 100, 100                          |         |
| `early_level` | Early Level | 0 to 100 %       | 10    | 8, 8, 8                               |         |
| `late_level`  | Late Level  | 0 to 100 %       | 20    | 16, 20, 45                            |         |
| `size`        | Size        | 10 to 60 m       | 24    | 40, 40, 40                            |         |
| `width`       | Width       | 50 to 150 %      | 100   |                                       |         |
| `delay`       | Predelay    | 0 to 100 ms      | 4     | 22, 22, 22                            |         |
| `diffuse`     | Diffuse     | 0 to 100 %       | 90    |                                       |         |
| `low_cut`     | Low Cut     | 0 to 200 Hz      | 4     | 120, 120, 120                         |         |
| `low_xo`      | Low Cross   | 200 to 1200 Hz   | 500   |                                       |         |
| `low_mult`    | Low Mult    | 0.5 to 2.5 X     | 1.3   | 0.7, 0.7, 0.8                         |         |
| `high_cut`    | High Cut    | 1000 to 16000 Hz | 7600  | 6500, 6500, 6500                      |         |
| `high_xo`     | High Cross  | 1000 to 16000 Hz | 5500  |                                       |         |
| `high_mult`   | High Mult   | 0.2 to 1.2 X     | 0.5   |                                       |         |
| `spin`        | Spin        | 0 to 10 Hz       | 3.3   | 1.8, 1.8, 1.8                         |         |
| `wander`      | Wander      | 0 to 40 ms       | 15    | 10, 10, 15                            |         |
| `decay`       | Decay       | 0.1 to 10 s      | 1.3   | 2.5, 4, 7                             |         |
| `early_send`  | Early Send  | 0 to 100 %       | 20    |                                       |         |
| `modulation`  | Modulation  | 0 to 100 %       | 15    |                                       |         |

## Oxidal Wah (Stereo)

`urn:oxidal:plugin:wah#stereo` · Filter · stereo · in 21 presets, such as Sixteenth Chop, Beefy Blues Stack · Brutal, Violet Fog, Sunset Riff, Starlit Lead, Vocal Lead.

| Control       | Name          | Range         | Usual | In Oxidal presets (low, middle, high) | Choices                                                                                                                                             |
| ------------- | ------------- | ------------- | ----- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `position`    | Position      | 0 to 100 %    | 50    | 10, 28, 45                            |                                                                                                                                                     |
| `resonance`   | Resonance     | 0 to 100 %    | 45    | 45, 45, 45                            |                                                                                                                                                     |
| `range`       | Range         | 0 to 100 %    | 75    | 70, 75, 75                            |                                                                                                                                                     |
| `mix`         | Mix           | 0 to 100 %    | 100   | 0, 75, 100                            |                                                                                                                                                     |
| `movement`    | Movement      | 0 to 2        | 0     | 1, 1, 1                               | 0 Pedal, 1 Touch, 2 Sweep                                                                                                                           |
| `voice`       | Voice         | 0 to 1        | 0     | 1, 1, 1                               | 0 Classic, 1 Vocal                                                                                                                                  |
| `depth`       | Depth         | -100 to 100 % | 60    | 45, 55, 65                            |                                                                                                                                                     |
| `sensitivity` | Sensitivity   | 0 to 100 %    | 50    | 55, 60, 60                            |                                                                                                                                                     |
| `attack`      | Attack        | 1 to 500 ms   | 10    | 8, 15, 15                             |                                                                                                                                                     |
| `release`     | Release       | 20 to 2000 ms | 150   | 140, 250, 250                         |                                                                                                                                                     |
| `rate`        | Rate          | 0.05 to 10 Hz | 1     | 1.1, 1.1, 1.1                         |                                                                                                                                                     |
| `sync`        | Sync to tempo | 0 to 1        | 0     |                                       |                                                                                                                                                     |
| `bpm`         | Tempo         | 40 to 240 BPM | 120   |                                       |                                                                                                                                                     |
| `division`    | Division      | 0 to 12       | 6     |                                       | 0 4 bars, 1 2 bars, 2 1 bar, 3 1/2 dotted, 4 1/2, 5 1/4 dotted, 6 1/4, 7 1/8 dotted, 8 1/4 triplet, 9 1/8, 10 1/8 triplet, 11 1/16, 12 1/16 triplet |

## GxBigMuffPi

`http://guitarix.sourceforge.net/plugins/gx_bmp_#_bmp_` · Distortion · mono · in 16 presets, such as Swamp Tremolo, Fuzz Furnace, Punk Pick, Synth Club, Plugin Pedal Lab, Octave Muff.

...

| Control   | Name    | Range  | Usual | In Oxidal presets (low, middle, high) | Choices |
| --------- | ------- | ------ | ----- | ------------------------------------- | ------- |
| `SUSTAIN` | SUSTAIN | 0 to 1 | 0.5   | 0.45, 0.55, 0.6                       |         |
| `TONE`    | TONE    | 0 to 1 | 0.5   | 0.38, 0.5, 0.5                        |         |
| `VOLUME`  | VOLUME  | 0 to 1 | 0.5   | 0.3, 0.5, 0.5                         |         |

## Oxidal Fuzz (Stereo)

`urn:oxidal:plugin:fuzz#stereo` · Distortion · stereo · in 15 presets, such as Violet Fog, Smoke And Sub, Clank And Chorus, Rattle And Roll, Wall Of Haze, Garage Sixty-Six.

| Control | Name  | Range       | Usual | In Oxidal presets (low, middle, high) | Choices           |
| ------- | ----- | ----------- | ----- | ------------------------------------- | ----------------- |
| `drive` | Drive | 0 to 100 %  | 55    | 32, 60, 70                            |                   |
| `tone`  | Tone  | 0 to 100 %  | 55    | 45, 55, 55                            |                   |
| `mix`   | Mix   | 0 to 100 %  | 75    | 0, 60, 100                            |                   |
| `level` | Level | -24 to 6 dB | 0     | -3, -2, 0                             |                   |
| `voice` | Voice | 0 to 1      | 0     |                                       | 0 Classic, 1 Full |
| `bias`  | Bias  | 0 to 100 %  | 25    |                                       |                   |

## GxRat

`http://guitarix.sourceforge.net/plugins/gx_aclipper_#_aclipper_` · Distortion · mono · in 14 presets, such as Grind Cellar, Plugin Pedal Lab, Neo-Soul Drive, Cold Echo Clean, Volume Swell Lead, Gritty Fusion Groove.

...

| Control  | Name   | Range     | Usual | In Oxidal presets (low, middle, high) | Choices |
| -------- | ------ | --------- | ----- | ------------------------------------- | ------- |
| `DRIVE`  | DRIVE  | 0 to 1    | 0.3   | 0.02, 0.4, 0.55                       |         |
| `LEVEL`  | LEVEL  | -20 to 12 | -7    | -9, -8, 4                             |         |
| `TONE`   | TONE   | 0 to 1    | 0.5   | 0.5, 0.5, 0.55                        |         |
| `BYPASS` | BYPASS | 0 to 1    | 1     |                                       |         |

## Simple amplifier

`http://plugin.org.uk/swh-plugins/amp` · Amplifier · mono · in 14 presets, such as Smooth Glass, Late Set, Boutique Air, Smoke And Sub, Rock Foundation, Fretless Portrait.

| Control | Name           | Range     | Usual | In Oxidal presets (low, middle, high) | Choices |
| ------- | -------------- | --------- | ----- | ------------------------------------- | ------- |
| `gain`  | Amps gain (dB) | -70 to 70 | 0     | 12, 16, 18.5                          |         |

## FOMP Phaser

`http://drobilla.net/plugins/fomp/cs_phaser1_lfo` · Phaser · mono · in 12 presets, such as Pocket Wire, Offbeat, Grind Cellar, Funk Machine, Rubber Pocket, Liquid Chrome.

Similar to CS Phaser 1, but the external modulation has been replaced by a built-in LFO.

| Control        | Name            | Range         | Usual | In Oxidal presets (low, middle, high) | Choices                                  |
| -------------- | --------------- | ------------- | ----- | ------------------------------------- | ---------------------------------------- |
| `in_gain`      | Input gain      | -40 to 10 dB  | 0     | -3, -3, -3                            |                                          |
| `sections`     | Sections        | 1 to 30       | 2     | 4, 4, 8                               |                                          |
| `freq`         | Frequency       | -6 to 6       | 0     |                                       |                                          |
| `lfo_freq`     | LFO frequency   | 0.01 to 30 Hz | 1     | 0.15, 0.4, 0.4                        |                                          |
| `lfo_waveform` | LFO waveform    | -1 to 1       | 0     |                                       | -1 Falling Saw, 0 Triangle, 1 Rising Saw |
| `mod_gain`     | Modulation gain | 0 to 10       | 1     | 1.5, 1.5, 1.5                         |                                          |
| `fb_gain`      | Feedback gain   | -1 to 1       | 0     | 0.35, 0.35, 0.35                      |                                          |
| `out_mix`      | Output mix      | -1 to 1       | 0     | 0.5, 0.5, 0.5                         |                                          |

## LittleFly

`https://github.com/brummer10/LittleFly.lv2#_LittleFly_` · Distortion · mono · in 12 presets, such as Plugin Pedal Lab, Pocket Overdrive, Stacked Drives, Slide Room, Fuzz Into Drive, Neo-Soul Drive.

...

| Control  | Name   | Range  | Usual | In Oxidal presets (low, middle, high) | Choices |
| -------- | ------ | ------ | ----- | ------------------------------------- | ------- |
| `BYPASS` | BYPASS | 0 to 1 | 1     |                                       |         |
| `VOLUME` | VOLUME | 0 to 1 | 0.5   | 0.45, 0.55, 0.6                       |         |

## MDA SubSynth

`http://drobilla.net/plugins/mda/SubSynth` · Distortion · stereo · in 11 presets, such as Low Lantern, Round Floor, Dub Depth, Synth Club, Elastic, Substation.

More bass than you could ever need! Be aware that you may be adding low frequency content outside the range of your monitor speakers. To avoid clipping, follow with a limiter plug-in (this can also give some giant hip-hop drum sounds!).

| Control   | Name    | Range  | Usual | In Oxidal presets (low, middle, high) | Choices                                           |
| --------- | ------- | ------ | ----- | ------------------------------------- | ------------------------------------------------- |
| `type`    | Type    | 0 to 1 | 0     |                                       | 0 Distort, 0.25 Divide, 0.5 Invert, 0.75 Key Osc. |
| `level`   | Level   | 0 to 1 | 0.3   | 0.3, 0.45, 0.5                        |                                                   |
| `tune`    | Tune    | 0 to 1 | 0.6   |                                       |                                                   |
| `dry_mix` | Dry Mix | 0 to 1 | 1     | 0, 0, 0                               |                                                   |
| `thresh`  | Thresh  | 0 to 1 | 0.6   | 0.35, 0.35, 0.35                      |                                                   |
| `release` | Release | 0 to 1 | 0.65  |                                       |                                                   |

## GxChorus-Stereo

`http://guitarix.sourceforge.net/plugins/gx_chorus_stereo#_chorus_stereo` · Chorus · stereo · in 11 presets, such as Two Rooms, Clear Current, Velvet Room, Interlace, Chrome Night, Glass and Teeth.

"In music, a chorus effect (sometimes chorusing or chorused effect) occurs when individual sounds with roughly the same timbre and nearly (but never exactly) the same pitch converge and are perceived as one. While similar sounds coming from multiple sources can occur naturally (as in the case of a choir or string orchestra), it can also be simulated using an electronic effects unit or signal processing device." Wikipedia *Unofficial documentation source: http://en.wikipedia.org/wiki/Chorus_effect

| Control  | Name   | Range        | Usual | In Oxidal presets (low, middle, high) | Choices |
| -------- | ------ | ------------ | ----- | ------------------------------------- | ------- |
| `level`  | Level  | 0 to 1       | 0.5   | 0.25, 0.25, 0.25                      |         |
| `delay`  | Delay  | 0 to 0.2     | 0.02  |                                       |         |
| `depth`  | Depth  | 0 to 1       | 0.02  | 0.012, 0.012, 0.012                   |         |
| `freq`   | Freq   | 0.1 to 10 Hz | 3     | 0.7, 0.7, 0.7                         |         |
| `BYPASS` | BYPASS | 0 to 1       | 1     |                                       |         |

## GxZita_rev1-Stereo

`http://guitarix.sourceforge.net/plugins/gx_zita_rev1_stereo#_zita_rev1_stereo` · Reverb · stereo · in 10 presets, such as Afterlight, Two Horizons, Low Gravity, Ash Field, Orbit, Held Light.

...

| Control       | Name        | Range         | Usual | In Oxidal presets (low, middle, high) | Choices |
| ------------- | ----------- | ------------- | ----- | ------------------------------------- | ------- |
| `level`       | LEVEL       | -60 to 4      | 0     |                                       |         |
| `EQ2_FREQ`    | EQ2_FREQ    | 160 to 10000  | 1500  |                                       |         |
| `EQ1_LEVEL`   | EQ1_LEVEL   | -15 to 15     | 0     |                                       |         |
| `EQ1_FREQ`    | EQ1_FREQ    | 40 to 2500    | 315   |                                       |         |
| `IN_DELAY`    | IN_DELAY    | 20 to 100     | 60    | 25, 25, 25                            |         |
| `LOW_RT60`    | LOW_RT60    | 1 to 8        | 3     | 1.76, 2.4, 4                          |         |
| `LF_X`        | LF_X        | 50 to 1000    | 200   | 180, 180, 180                         |         |
| `HF_DAMPING`  | HF_DAMPING  | 1500 to 23500 | 6000  | 6500, 6500, 6500                      |         |
| `MID_RT60`    | MID_RT60    | 1 to 8        | 2     | 2.2, 4, 5                             |         |
| `DRY_WET_MIX` | DRY_WET_MIX | -1 to 1       | 0     | -0.65, -0.65, 1                       |         |
| `EQ2_LEVEL`   | EQ2_LEVEL   | -15 to 15     | 0     |                                       |         |

## Oxidal Hold (Stereo)

`urn:oxidal:plugin:hold#stereo` · Spectral · stereo · in 9 presets, such as Slow Weather, Glass Atrium, Soft Ruin, Three Skies, Ambient Choir, Octave Orchestra.

Stereo Hold: each side keeps its own sound. Width pulls the held sides toward the centre (100 keeps the original image); Focus keeps only the note's partials, not noise or room.

| Control   | Name    | Range          | Usual | In Oxidal presets (low, middle, high) | Choices |
| --------- | ------- | -------------- | ----- | ------------------------------------- | ------- |
| `hold`    | Hold    | 0 to 1         | 0     | 0, 1, 1                               |         |
| `attack`  | Attack  | 10 to 5000 ms  | 300   | 600, 700, 900                         |         |
| `release` | Release | 10 to 10000 ms | 1500  | 3500, 3500, 5000                      |         |
| `level`   | Level   | -40 to 6 dB    | 0     | -9, -9, -4                            |         |
| `dry`     | Dry     | 0 to 1         | 1     | 0, 0, 1                               |         |
| `focus`   | Focus   | 0 to 100 %     | 80    | 80, 85, 85                            |         |
| `width`   | Width   | 0 to 100 %     | 50    | 70, 70, 80                            |         |

## Calf Saturator

`http://calf.sourceforge.net/plugins/Saturator` · Distortion · stereo · in 8 presets, such as Low Lantern, Broken Radio, Chicken Scratch, Envelope Bass, Round Floor, Funk Machine.

| Control        | Name          | Range          | Usual | In Oxidal presets (low, middle, high) | Choices |
| -------------- | ------------- | -------------- | ----- | ------------------------------------- | ------- |
| `bypass`       | Bypass        | 0 to 1         | 0     |                                       |         |
| `level_in`     | Input Gain    | 0.0156 to 64   | 1     |                                       |         |
| `level_out`    | Output Gain   | 0.0156 to 64   | 1     |                                       |         |
| `mix`          | Mix           | 0 to 1         | 1     | 0.5, 0.6, 0.7                         |         |
| `drive`        | Saturation    | 0.1 to 10      | 5     | 2, 3, 5                               |         |
| `blend`        | Blend         | -10 to 10      | 10    | 5, 5, 5                               |         |
| `lp_pre_freq`  | Lowpass       | 10 to 20000 Hz | 20000 |                                       |         |
| `hp_pre_freq`  | Highpass      | 10 to 20000 Hz | 10    |                                       |         |
| `lp_post_freq` | Lowpass       | 10 to 20000 Hz | 20000 |                                       |         |
| `hp_post_freq` | Highpass      | 10 to 20000 Hz | 10    |                                       |         |
| `p_freq`       | Tone          | 80 to 8000 Hz  | 2000  |                                       |         |
| `p_level`      | Amount        | 0.0625 to 16   | 1     |                                       |         |
| `p_q`          | Gradient      | 0.1 to 10      | 1     |                                       |         |
| `pre`          | Activate Pre  | 0 to 1         | 0     |                                       |         |
| `post`         | Activate Post | 0 to 1         | 0     |                                       |         |

## FOMP Auto-wah

`http://drobilla.net/plugins/fomp/autowah` · Filter · mono · in 8 presets, such as Pocket Wire, Chicken Scratch, Funk Machine, Funk And Soul Grid, Amazon Groove, Rubber Pocket.

| Control | Name  | Range     | Usual | In Oxidal presets (low, middle, high) | Choices |
| ------- | ----- | --------- | ----- | ------------------------------------- | ------- |
| `drive` | Drive | -20 to 20 | 0     | 3, 4, 5                               |         |
| `decay` | Decay | 0 to 1    | 0.5   | 0.22, 0.22, 0.3                       |         |
| `range` | Range | 0 to 1    | 0.5   | 0.6, 0.65, 0.8                        |         |
| `freq`  | Freq  | 0 to 1    | 0.5   | 0.2, 0.35, 0.4                        |         |
| `mix`   | Mix   | 0 to 1    | 0.5   | 0.45, 0.65, 0.8                       |         |

## MDA Leslie

`http://drobilla.net/plugins/mda/Leslie` · Simulator · stereo · in 7 presets, such as Broken Radio, Warm Hour, Long Division, Cassette Porch, Late Lounge, Long Arc.

No overdrive or speaker cabinet simulation is added - you may want to combine this plug-in with Combo. For a much thicker sound try combining two Leslie plug-ins in series!

| Control    | Name     | Range  | Usual | In Oxidal presets (low, middle, high) | Choices                  |
| ---------- | -------- | ------ | ----- | ------------------------------------- | ------------------------ |
| `mode`     | Mode     | 0 to 1 | 0.5   | 0.2, 0.2, 0.8                         | 0 Stop, 0.5 Slow, 1 Fast |
| `lo_width` | Lo Width | 0 to 1 | 0.5   |                                       |                          |
| `lo_throb` | Lo Throb | 0 to 1 | 0.6   |                                       |                          |
| `hi_width` | Hi Width | 0 to 1 | 0.7   |                                       |                          |
| `hi_depth` | Hi Depth | 0 to 1 | 0.6   |                                       |                          |
| `hi_throb` | Hi Throb | 0 to 1 | 0.7   |                                       |                          |
| `x_over`   | X-Over   | 0 to 1 | 0.48  |                                       |                          |
| `output`   | Output   | 0 to 1 | 0.5   |                                       |                          |
| `speed`    | Speed    | 0 to 1 | 0.5   | 0.15, 0.2, 0.8                        |                          |

## GxTremolo

`http://guitarix.sourceforge.net/plugins/gx_tremolo#_tremolo` · Modulator · mono · in 7 presets, such as Porch Light, Swamp Tremolo, Late Lounge, Velvet Room, Coastline, Blue Hour.

Model of a vactrol tremolo unit by "transmogrify" ** c.f. http://sourceforge.net/apps/phpbb/guitarix/viewtopic.php?f=7&t=44&p=233&hilit=transmogrifox#p233 ** http://transmogrifox.webs.com/vactrol.m *Unofficial documentation

| Control   | Name    | Range        | Usual | In Oxidal presets (low, middle, high) | Choices            |
| --------- | ------- | ------------ | ----- | ------------------------------------- | ------------------ |
| `dry_wet` | Dry/Wet | 0 to 100     | 50    | 60, 70, 100                           |                    |
| `mode`    | Mode    | 0 to 1       | 0     |                                       | 0 triangle, 1 sine |
| `depth`   | Depth   | 0 to 1       | 0.5   | 0.2, 0.35, 0.55                       |                    |
| `freq`    | Freq    | 0.1 to 50 Hz | 5     | 1.7, 3.5, 4.5                         |                    |
| `reset`   | Reset   | 0 to 1       | 0     |                                       |                    |

## Calf Multi Chorus

`http://calf.sourceforge.net/plugins/MultiChorus` · Modulator · stereo · in 6 presets, such as Low Lantern, Chicken Scratch, Round Floor, Studio Glass, Open Fields, Bright Stack.

| Control     | Name              | Range          | Usual | In Oxidal presets (low, middle, high) | Choices |
| ----------- | ----------------- | -------------- | ----- | ------------------------------------- | ------- |
| `min_delay` | Min Delay         | 0.1 to 10 ms   | 5     | 5, 5, 5                               |         |
| `mod_depth` | Mod Depth         | 0.1 to 10 ms   | 6     | 3, 3, 3                               |         |
| `mod_rate`  | Mod Rate          | 0.01 to 20 Hz  | 0.1   | 0.3, 0.3, 0.3                         |         |
| `stereo`    | Stereo Phase      | 0 to 360 deg   | 180   |                                       |         |
| `voices`    | Voices            | 1 to 8         | 4     | 4, 4, 4                               |         |
| `vphase`    | Inter-Voice Phase | 0 to 360 deg   | 64    |                                       |         |
| `amount`    | Amount            | 0 to 4         | 0.5   | 0.5, 0.8, 0.9                         |         |
| `dry`       | Dry Amount        | 0 to 4         | 0.5   | 0, 0.4, 0.6                           |         |
| `freq`      | Center Frq 1      | 10 to 20000 Hz | 100   |                                       |         |
| `freq2`     | Center Frq 2      | 10 to 20000 Hz | 5000  |                                       |         |
| `q`         | Q                 | 0.125 to 8     | 0.125 |                                       |         |
| `overlap`   | Overlap           | 0 to 1         | 0.75  |                                       |         |
| `on`        | Active            | 0 to 1         | 1     |                                       |         |
| `level_in`  | Input Gain        | 0.0156 to 64   | 1     |                                       |         |
| `level_out` | Output Gain       | 0.0156 to 64   | 1     |                                       |         |
| `lfo`       | LFO               | 0 to 1         | 1     |                                       |         |

## GxTape

`http://guitarix.sourceforge.net/plugins/gxtape#tape` · Filter · mono · in 6 presets, such as Dust Road, Broken Radio, Slow Burn, Cassette Porch, Motown Pocket, Small Hours.

| Control     | Name         | Range     | Usual | In Oxidal presets (low, middle, high) | Choices |
| ----------- | ------------ | --------- | ----- | ------------------------------------- | ------- |
| `on`        | On           | 0 to 1    | 1     |                                       |         |
| `drive`     | Drive        | 0 to 1    | 0.5   | 0.25, 0.35, 0.5                       |         |
| `wowdepth`  | WowDepth     | 0 to 0.03 | 0.02  | 0.003, 0.01, 0.03                     |         |
| `wowfreq`   | WowFreq      | 0 to 4    | 1.4   |                                       |         |
| `flutdepth` | FlutterDepth | 0 to 0.03 | 0.02  | 0.002, 0.005, 0.02                    |         |
| `flutfreq`  | FluterFreq   | 4 to 60   | 20    |                                       |         |
| `hiss`      | Hiss         | 0 to 1    | 0.4   | 0, 0.1, 0.4                           |         |
| `type`      | Type         | 0 to 1    | 0     |                                       |         |
| `speed`     | Speed        | 0 to 1    | 0     |                                       |         |
| `gain`      | Gain         | 0 to 1    | 0.5   |                                       |         |

## ZamEQ2

`urn:zamaudio:ZamEQ2` · Equaliser · mono · in 6 presets, such as Eight Strings Down, Texas Scoop · Broad Wah, Tight Gate Rhythm, Singing Vibrato Blues, Mid Push Desert Riff, Porch Run.

Two band parametric equaliser with high and low shelving circuits.

| Control  | Name        | Range          | Usual | In Oxidal presets (low, middle, high) | Choices |
| -------- | ----------- | -------------- | ----- | ------------------------------------- | ------- |
| `boost1` | Boost/Cut 1 | -50 to 20 dB   | 0     | -2, 1, 6                              |         |
| `bw1`    | Bandwidth 1 | 0.1 to 6       | 1     | 1, 1, 1                               |         |
| `f1`     | Frequency 1 | 20 to 14000 Hz | 500   | 500, 800, 1000                        |         |
| `boost2` | Boost/Cut 2 | -50 to 20 dB   | 0     | -2, 0, 1.5                            |         |
| `bw2`    | Bandwidth 2 | 0.1 to 6       | 1     | 1, 1, 1                               |         |
| `f2`     | Frequency 2 | 20 to 14000 Hz | 3000  | 3000, 3000, 3000                      |         |
| `boostl` | Boost/Cut L | -50 to 20 dB   | 0     | -3, 0, 0                              |         |
| `fl`     | Frequency L | 20 to 14000 Hz | 250   | 100, 100, 100                         |         |
| `boosth` | Boost/Cut H | -50 to 20 dB   | 0     | 0, 0, 0                               |         |
| `fh`     | Frequency H | 20 to 14000 Hz | 8000  | 5000, 5000, 5000                      |         |
| `master` | Master Gain | -12 to 12 dB   | 0     |                                       |         |
| `peaks`  | Peaks ON    | 0 to 1         | 0     |                                       |         |

## MDA Degrade

`http://drobilla.net/plugins/mda/Degrade` · Distortion · stereo · in 5 presets, such as Broken Radio, Soft Ruin, Bell Foundry, Cassette Porch, Synth Lanes.

| Control     | Name        | Range  | Usual | In Oxidal presets (low, middle, high) | Choices |
| ----------- | ----------- | ------ | ----- | ------------------------------------- | ------- |
| `headroom`  | Headroom    | 0 to 1 | 0.8   | 0.7, 0.7, 0.7                         |         |
| `quant`     | Quant       | 0 to 1 | 0.5   | 0.15, 0.3, 0.35                       |         |
| `rate`      | Rate        | 0 to 1 | 0.65  | 0.25, 0.4, 0.5                        |         |
| `post_filt` | Post Filter | 0 to 1 | 0.9   | 0.6, 0.6, 0.6                         |         |
| `non_lin`   | Non-Lin     | 0 to 1 | 0.58  | 0.6, 0.6, 0.6                         |         |
| `output`    | Output      | 0 to 1 | 0.5   | 0.4, 0.4, 0.4                         |         |

## MDA RezFilter

`http://drobilla.net/plugins/mda/RezFilter` · Filter · stereo · in 4 presets, such as Reed Circuit, Low Lantern, Envelope Bass, Synth Club.

| Control    | Name     | Range  | Usual | In Oxidal presets (low, middle, high) | Choices |
| ---------- | -------- | ------ | ----- | ------------------------------------- | ------- |
| `freq`     | Freq     | 0 to 1 | 0.33  | 0.25, 0.4, 0.5                        |         |
| `res`      | Res      | 0 to 1 | 0.7   | 0.3, 0.55, 0.6                        |         |
| `output`   | Output   | 0 to 1 | 0.5   | 0.55, 0.6, 0.6                        |         |
| `env_vcf`  | Env->VCF | 0 to 1 | 0.85  | 0.2, 0.7, 0.8                         |         |
| `attack`   | Attack   | 0 to 1 | 0     |                                       |         |
| `release`  | Release  | 0 to 1 | 0.5   |                                       |         |
| `lfo_vcf`  | LFO->VCF | 0 to 1 | 0.7   | 0.2, 0.5, 0.5                         |         |
| `lfo_rate` | LFO Rate | 0 to 1 | 0.4   | 0.3, 0.3, 0.3                         |         |
| `trigger`  | Trigger  | 0 to 1 | 0     |                                       |         |
| `max_freq` | Max Freq | 0 to 1 | 0.75  |                                       |         |

## Reverse Delay (5s max)

`http://plugin.org.uk/swh-plugins/revdelay` · Delay · mono · in 4 presets, such as Soft Ruin, Three Skies, Glass Steps, Night Conveyor.

| Control      | Name              | Range     | Usual | In Oxidal presets (low, middle, high) | Choices |
| ------------ | ----------------- | --------- | ----- | ------------------------------------- | ------- |
| `delay_time` | Delay Time (s)    | 0 to 5    | 0     | 0.4, 0.42, 1.2                        |         |
| `dry_level`  | Dry Level (dB)    | -70 to 0  | 0     | -70, -70, -3                          |         |
| `wet_level`  | Wet Level (dB)    | -70 to 0  | 0     | -70, -6, -6                           |         |
| `feedback`   | Feedback          | 0 to 1    | 0     | 0.2, 0.2, 0.25                        |         |
| `xfade_samp` | Crossfade samples | 0 to 5000 | 1250  | 1250, 1250, 2500                      |         |

## MDA RingMod

`http://drobilla.net/plugins/mda/RingMod` · Modulator · stereo · in 4 presets, such as Soft Ruin, Bell Foundry, Glass Steps, Synth Lanes.

Simple ring modulator with sine-wave oscillator. Can be used as a high-frequency enhancer for drum sounds (when mixed with the original), adding dissonance to pitched material, and severe tremolo (at low frequency settings).

| Control    | Name     | Range  | Usual  | In Oxidal presets (low, middle, high) | Choices |
| ---------- | -------- | ------ | ------ | ------------------------------------- | ------- |
| `freq`     | Freq     | 0 to 1 | 0.0625 | 0.04, 0.1, 0.15                       |         |
| `fine`     | Fine     | 0 to 1 | 0      | 0, 0.1, 0.2                           |         |
| `feedback` | Feedback | 0 to 1 | 0      | 0.1, 0.15, 0.3                        |         |

## GxOC-2

`http://guitarix.sourceforge.net/plugins/gx_oc_2_#_oc_2_` · Pitch Shifter · mono · in 3 presets, such as Low Lantern, Envelope Bass, Disco Pulse.

...

| Control   | Name    | Range  | Usual | In Oxidal presets (low, middle, high) | Choices |
| --------- | ------- | ------ | ----- | ------------------------------------- | ------- |
| `DIRECT`  | DIRECT  | 0 to 1 | 0.5   | 0, 0.2, 0.2                           |         |
| `OCTAVE1` | OCTAVE1 | 0 to 1 | 0.5   | 0.6, 0.72, 0.72                       |         |
| `OCTAVE2` | OCTAVE2 | 0 to 1 | 0.5   | 0, 0.08, 0.08                         |         |

## GxShimmizita

`http://guitarix.sourceforge.net/plugins/gx_shimmizita_#_shimmizita_` · Reverb · stereo · in 2 presets, such as Glass Atrium, Three Skies.

...

| Control    | Name     | Range         | Usual | In Oxidal presets (low, middle, high) | Choices |
| ---------- | -------- | ------------- | ----- | ------------------------------------- | ------- |
| `CONTROL`  | CONTROL  | 0 to 1        | 0.5   |                                       |         |
| `DEPTH`    | DEPTH    | 0 to 1        | 0     |                                       |         |
| `DRYWET`   | DRYWET   | 0 to 1        | 0.5   | 1, 1, 1                               |         |
| `ENVELOPE` | ENVELOPE | 0.1 to 3      | 1     |                                       |         |
| `F1`       | F1       | 50 to 1000    | 200   |                                       |         |
| `F2`       | F2       | 1500 to 23500 | 6000  |                                       |         |
| `MODE`     | MODE     | -3 to 3       | 0     |                                       |         |
| `PSDRYWET` | PSDRYWET | 0 to 1        | 0.5   | 0.5, 0.5, 0.5                         |         |
| `SHIFT`    | SHIFT    | -6 to 6       | 0     | 0, 0, 0                               |         |
| `SPEED`    | SPEED    | 0.1 to 10     | 0.1   |                                       |         |
| `T60DS`    | T60DS    | 1 to 8        | 3     | 4, 5, 5                               |         |
| `T60M`     | T60M     | 1 to 8        | 2     | 4, 5, 5                               |         |

## MDA Tracker

`http://drobilla.net/plugins/mda/Tracker` · Spectral · stereo · in 2 presets, such as Reed Circuit, Long Division.

This plug-in tracks the frequency of the input signal with an oscillator, ring modulator or filter. The pitch tracking only works with monophonic inputs, but can create interesting effects on unpitched sounds such as drums. This plug can be used with white or pink noise inputs to generate random pitch sequences. Interesting evolving soundscapes can be made with a drum loop input and Tracker, RezFilter and Delay in series.

| Control     | Name      | Range  | Usual | In Oxidal presets (low, middle, high) | Choices                                                                                               |
| ----------- | --------- | ------ | ----- | ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `mode`      | Mode      | 0 to 1 | 0     | 0.1, 0.4, 0.5                         | 0 Sine oscillator, 0.25 Square oscillator, 0.5 Sawtooth oscillator, 0.75 Ring modulator, 1 Peaking EQ |
| `dynamics`  | Dynamics  | 0 to 1 | 1     |                                       |                                                                                                       |
| `mix`       | Mix       | 0 to 1 | 1     | 1, 1, 1                               |                                                                                                       |
| `glide`     | Glide     | 0 to 1 | 0.97  | 0.6, 0.7, 0.9                         |                                                                                                       |
| `transpose` | Transpose | 0 to 1 | 0.5   | 0.25, 0.5, 0.5                        |                                                                                                       |
| `maximum`   | Maximum   | 0 to 1 | 0.8   |                                       |                                                                                                       |
| `trigger`   | Trigger   | 0 to 1 | 0.5   |                                       |                                                                                                       |
| `output`    | Output    | 0 to 1 | 0.5   |                                       |                                                                                                       |

## GxDuckDelay-Stereo

`http://guitarix.sourceforge.net/plugins/gx_duck_delay_st_#_duck_delay_st_` · Delay · stereo · in 2 presets, such as Ducked Lead, Long Division.

The delayed signal added to output dependent of input signal amplitude. If the input signal is high. The delayed signal turned off, and vise versa. The switching controlled by envelope follower

| Control      | Name       | Range       | Usual | In Oxidal presets (low, middle, high) | Choices |
| ------------ | ---------- | ----------- | ----- | ------------------------------------- | ------- |
| `AMOUNT`     | AMOUNT     | 0 to 56     | 0.5   | 34, 38, 40                            |         |
| `ATTACK`     | ATTACK     | 0.05 to 0.5 | 0.1   |                                       |         |
| `COLORATION` | COLORATION | -1 to 1     | 0     |                                       |         |
| `EFFECT`     | EFFECT     | -16 to 4    | 0     | -3, -3, -3                            |         |
| `FEEDBACK`   | FEEDBACK   | 0 to 1      | 0     | 0.4, 0.5, 0.5                         |         |
| `PINGPONG`   | PINGPONG   | 0 to 1      | 0     |                                       |         |
| `RELEASE`    | RELEASE    | 0.05 to 2   | 0.1   |                                       |         |
| `TIME`       | TIME       | 1 to 2000   | 500   | 375, 420, 520                         |         |
| `BYPASS`     | BYPASS     | 0 to 1      | 1     |                                       |         |

## Calf Vintage Delay

`http://calf.sourceforge.net/plugins/VintageDelay` · Delay · stereo · in 2 presets, such as Porch Light, Open Fields.

| Control         | Name                  | Range          | Usual | In Oxidal presets (low, middle, high) | Choices                                       |
| --------------- | --------------------- | -------------- | ----- | ------------------------------------- | --------------------------------------------- |
| `on`            | Active                | 0 to 1         | 1     |                                       |                                               |
| `level_in`      | Input Gain            | 0.0156 to 64   | 1     |                                       |                                               |
| `level_out`     | Output Gain           | 0.0156 to 64   | 1     |                                       |                                               |
| `subdiv`        | Subdivide             | 1 to 16        | 4     |                                       |                                               |
| `time_l`        | Time L                | 1 to 16        | 3     |                                       |                                               |
| `time_r`        | Time R                | 1 to 16        | 5     |                                       |                                               |
| `feedback`      | Feedback              | 0 to 1         | 0.5   | 0.12, 0.15, 0.15                      |                                               |
| `amount`        | Wet                   | 0 to 4         | 0.25  | 0.5, 0.6, 0.6                         |                                               |
| `mix_mode`      | Mix mode              | 0 to 3         | 1     | 0, 0, 0                               | 0 Stereo, 1 Ping-Pong, 2 L then R, 3 R then L |
| `medium`        | Medium                | 0 to 2         | 1     | 1, 1, 1                               | 0 Plain, 1 Tape, 2 Old Tape                   |
| `dry`           | Dry                   | 0 to 4         | 1     | 1, 1, 1                               |                                               |
| `width`         | Stereo Width          | -1 to 1        | 1     |                                       |                                               |
| `fragmentation` | Fragmentation         | 0 to 1         | 0     |                                       | 0 Repeating, 1 Pattern                        |
| `pbeats`        | Pattern Beats         | 1 to 8         | 4     |                                       |                                               |
| `pfrag`         | Pattern Fragmentation | 1 to 8         | 4     |                                       |                                               |
| `timing`        | Timing                | 0 to 3         | 0     | 1, 1, 1                               | 0 BPM, 1 ms, 2 Hz, 3 Sync                     |
| `bpm`           | BPM                   | 30 to 300 BPM  | 120   |                                       |                                               |
| `ms`            | ms                    | 10 to 2000 ms  | 500   | 90, 110, 110                          |                                               |
| `hz`            | Frequency             | 0.01 to 100 Hz | 2     |                                       |                                               |
| `bpm_host`      | Host BPM              | 1 to 300 BPM   | 120   |                                       |                                               |

## Oxidal Filter (Stereo)

`urn:oxidal:plugin:filter#stereo` · Filter · stereo · in 2 presets, such as Beefy Blues Stack · Brutal, Blue Hammer · Half Step.

Removes low rumble and harsh highs in one block. Low cut removes what is below its frequency and is off at 20 Hz; High cut removes what is above its frequency and is off at 20 kHz. Each has its own slope: 6 dB per octave is gentle, 12 is a normal cut and 24 is steep. Resonance lifts the sound at each corner of a 12 or 24 dB cut, up to 12 dB. Knob and scene changes glide without clicks. With both cuts off and Level at 0 the signal is untouched. No latency.

| Control      | Name           | Range          | Usual | In Oxidal presets (low, middle, high) | Choices                              |
| ------------ | -------------- | -------------- | ----- | ------------------------------------- | ------------------------------------ |
| `low_cut`    | Low cut        | 20 to 2000 Hz  | 20    | 34, 72, 100                           |                                      |
| `low_slope`  | Low cut slope  | 0 to 2         | 1     | 0, 1, 1                               | 0 6 dB/oct, 1 12 dB/oct, 2 24 dB/oct |
| `high_cut`   | High cut       | 40 to 20000 Hz | 20000 | 8500, 8500, 8500                      |                                      |
| `high_slope` | High cut slope | 0 to 2         | 1     | 0, 0, 0                               | 0 6 dB/oct, 1 12 dB/oct, 2 24 dB/oct |
| `resonance`  | Resonance      | 0 to 100 %     | 0     |                                       |                                      |
| `level`      | Level          | -12 to 12 dB   | 0     | -11, 2, 7                             |                                      |

## GxMXR Distortion

`http://guitarix.sourceforge.net/plugins/gx_mxrdist_#_mxrdist_` · Distortion · mono · in 2 presets, such as Neoclassical Stack, Baroque Stack Lead.

...

| Control  | Name   | Range  | Usual | In Oxidal presets (low, middle, high) | Choices |
| -------- | ------ | ------ | ----- | ------------------------------------- | ------- |
| `VOLUME` | VOLUME | 0 to 1 | 0.5   | 0.55, 0.55, 0.55                      |         |
| `DRIVE`  | DRIVE  | 0 to 1 | 0.5   | 0.2, 0.45, 0.6                        |         |

## GxAutoWah

`http://guitarix.sourceforge.net/plugins/gxautowah#autowah` · Filter · mono · in 2 presets, such as Elastic, Pocket Chime.

Analog wah emulation of the classic Dunlop Crybaby

| Control  | Name   | Range  | Usual | In Oxidal presets (low, middle, high) | Choices |
| -------- | ------ | ------ | ----- | ------------------------------------- | ------- |
| `BYPASS` | BYPASS | 0 to 1 | 1     |                                       |         |

## Oxidal Moment (Stereo)

`urn:oxidal:plugin:moment#stereo` · Delay · stereo · in 1 presets, such as Caught Moments.

Stereo Moment: each side has its own memory. Width 0 keeps the incoming stereo picture; higher values add each mode's own movement: Tape plays one side backwards, Stretch and Slip pan slowly, Touch pans while a slice is held, Smear scatters its taps and Delay crosses from side to side. All other controls work as in the mono plugin. No latency.

| Control    | Name      | Range         | Usual | In Oxidal presets (low, middle, high) | Choices                                                                                                                                             |
| ---------- | --------- | ------------- | ----- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clock`    | Clock     | 0 to 100 %    | 100   | 75, 75, 75                            |                                                                                                                                                     |
| `steps`    | Steps     | 0 to 1        | 1     |                                       |                                                                                                                                                     |
| `grit`     | Grit      | 0 to 100 %    | 0     | 0, 0, 0                               |                                                                                                                                                     |
| `route`    | Route     | 0 to 2        | 1     | 0, 1, 1                               | 0 Input, 1 Input and loop, 2 Loop                                                                                                                   |
| `balance`  | Balance   | 0 to 100 %    | 50    | 30, 70, 75                            |                                                                                                                                                     |
| `catch`    | Catch     | 0 to 1        | 0     | 0, 1, 1                               |                                                                                                                                                     |
| `loopmode` | Loop mode | 0 to 2        | 0     | 0, 1, 1                               | 0 Tape, 1 Stretch, 2 Touch                                                                                                                          |
| `length`   | Length    | 0 to 100 %    | 100   | 30, 45, 45                            |                                                                                                                                                     |
| `move`     | Move      | 0 to 100 %    | 71    | 29, 56, 60                            |                                                                                                                                                     |
| `overdub`  | Overdub   | 0 to 1        | 0     |                                       |                                                                                                                                                     |
| `fade`     | Fade      | 0 to 100 %    | 100   |                                       |                                                                                                                                                     |
| `direct`   | Direct    | 0 to 100 %    | 0     | 0, 40, 40                             |                                                                                                                                                     |
| `wet`      | Wet on    | 0 to 1        | 1     |                                       |                                                                                                                                                     |
| `wetmode`  | Wet mode  | 0 to 2        | 0     | 0, 1, 1                               | 0 Smear, 1 Delay, 2 Slip                                                                                                                            |
| `time`     | Time      | 0 to 100 %    | 50    | 35, 52, 62                            |                                                                                                                                                     |
| `shape`    | Shape     | 0 to 100 %    | 50    | 35, 60, 90                            |                                                                                                                                                     |
| `tone`     | Tone      | 0 to 100 %    | 70    | 45, 45, 45                            |                                                                                                                                                     |
| `chance`   | Chance    | 0 to 100 %    | 100   |                                       |                                                                                                                                                     |
| `freeze`   | Freeze    | 0 to 1        | 0     | 0, 0, 0                               |                                                                                                                                                     |
| `link`     | Link      | 0 to 3        | 0     |                                       | 0 Off, 1 Loop follows Time, 2 Time follows loop, 3 Tempo                                                                                            |
| `bpm`      | BPM       | 40 to 240 BPM | 120   |                                       |                                                                                                                                                     |
| `division` | Division  | 0 to 12       | 2     |                                       | 0 4 bars, 1 2 bars, 2 1 bar, 3 1/2 dotted, 4 1/2, 5 1/4 dotted, 6 1/4, 7 1/8 dotted, 8 1/4 triplet, 9 1/8, 10 1/8 triplet, 11 1/16, 12 1/16 triplet |
| `width`    | Width     | 0 to 100 %    | 0     | 40, 80, 100                           |                                                                                                                                                     |
| `mix`      | Mix       | 0 to 100 %    | 50    | 50, 50, 50                            |                                                                                                                                                     |
