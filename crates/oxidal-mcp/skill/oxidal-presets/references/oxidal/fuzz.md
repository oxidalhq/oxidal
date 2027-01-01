<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Fuzz

Oxidal Fuzz clips the signal hard and blends it with the clean one. It is an original Rust LV2 effect in mono and stereo. Put it before an amp or capture. Scenes can change every control.

## How it works

```mermaid
flowchart LR
  In --> Clip[Gain from Drive, then clip]
  Clip --> Tone[Tone low-pass]
  Tone --> Mix[Blend by Mix]
  In -->|clean| Mix
  Mix --> Level --> Out
```

- **Classic** is the first version. Older presets keep it, and it gives the same samples as before. It clips both halves of the wave alike.
- **Full** first removes rumble below 40 Hz. It clips at twice the sample rate, so less off-key sound folds back from high notes. In the test with a 3 kHz note, two of those stray tones are at least 15 dB lower than in Classic. Full also evens out the loudness as Drive changes. Use it for a new preset.

## Controls

| Control | Symbol  | Range        | Default | What it does                                                                      |
| ------- | ------- | ------------ | ------- | --------------------------------------------------------------------------------- |
| Drive   | `drive` | 0 to 100 %   | 55      | Gain into the clip. See below                                                     |
| Tone    | `tone`  | 0 to 100 %   | 55      | Dark to bright. Full: a low-pass from 500 Hz to 10 kHz, 2.6 kHz at 55             |
| Mix     | `mix`   | 0 to 100 %   | 75      | Clean to fuzz. 0 with Level at 0 dB is the clean signal                           |
| Level   | `level` | -24 to +6 dB | 0       | Output level of the whole block, clean part included                              |
| Voice   | `voice` | Classic/Full | Classic | Which version plays                                                               |
| Bias    | `bias`  | 0 to 100 %   | 25      | Full only. An off-centre clip. Higher values cut off quiet notes, so they sputter |

- **Drive** in Classic adds 0 dB at 0, 12.5 dB at 5, 17 dB at 10, 31 dB at 55 and 36 dB at 100. Nearly half of that range is used up by 10. Full goes evenly from 6 dB to 48 dB, with 29 dB at 55.
- **Tone** in Classic also changes the level of the fuzz, and its brightness depends on the sample rate. At 0 the fuzz part is silent and only the clean share of Mix is left. Full behaves alike at every sample rate.
- **Bias** works gently up to about 25. At 50 it already turns quiet notes down. Near 100 it turns everything down a lot.

## Input level

A hotter guitar, or a boost before Fuzz, gives more clipping and less difference between soft and loud playing. The gain lifts hiss and hum too.

Full aims for the same loudness at every Drive for a ringing note that peaks near -28 dBFS. Other levels come out differently. This table shows output level beside the input in dB, for a 147 Hz sine with Tone 55, Mix 100 and Bias 25. It was calculated from the code's equations, not measured on a device.

| Input peak | Full, Drive 0 | Full, Drive 55 | Full, Drive 100 | Classic, Drive 55 |
| ---------- | ------------- | -------------- | --------------- | ----------------- |
| -40 dBFS   | +9            | +13            | +23             | +28               |
| -28 dBFS   | +9            | +11            | +13             | +26               |
| -20 dBFS   | +9            | +6             | +5              | +20               |
| -10 dBFS   | +8            | -3             | -5              | +11               |

So Classic is much louder than the clean signal, and Full is about 11 to 14 dB quieter than Classic at the default settings. Measure scene levels again with Even out after a change of Voice, Drive or Mix.

## Place in the chain

- **Before the amp or capture:** the normal place. The amp then colours the fuzz.
- **After a wah:** the wah's peak then decides what clips most. See Oxidal Wah.
- **Before delay and reverb:** after them, each repeat and tail is clipped with the new notes, and quiet tails are raised.
- **After the cabinet:** the clip adds new treble that no cabinet filters. Follow it with a high cut if you do this.
- **With Sustain or Swell:** put those before Fuzz. They need the picking, and Fuzz flattens it.

## Mono, stereo, delay and scenes

- Stereo clips each side on its own.
- It reports no latency and leaves no tail.
- Full glides Drive, Tone, Mix, Level and Bias, each with a 10 ms time constant. Changing Voice crossfades with a 5 ms time constant.
- Classic does not smooth its own controls. A scene still moves them over the preset's fade, once per audio block. A large live or MIDI jump can click.
- For a clean and fuzz scene pair, set Voice once for the whole preset and change Mix and Level.

## When to choose it

- **Choose it** for hard, compressed clipping, or to blend dirt under a clean bass or guitar with Mix.
- **Choose Oxidal Overdrive instead** for light breakup that follows your touch, or an amp or pedal capture when you want one particular amp or pedal.
- **Choose Oxidal Sustain instead** when notes should last longer without more dirt.

## Checking a rig

| What the player notices              | Likely cause                                    | Change first                     |
| ------------------------------------ | ----------------------------------------------- | -------------------------------- |
| Far too loud when Fuzz comes in      | Classic is much louder than clean               | Level down, then Even out        |
| Drive does nothing above the bottom  | Classic uses most of its range early            | Voice to Full                    |
| Fuzz part is missing                 | Classic with Tone at 0, or Mix at 0             | Tone, then Mix                   |
| Harsh, off-key edge on high notes    | Folded tones from Classic's clip                | Voice to Full                    |
| Quiet notes cut out                  | Bias is high in Full                            | Bias to 25 or lower              |
| Hiss between notes                   | Drive raises the noise floor                    | Drive down, then a gate first    |
| Chords turn to mush                  | Clipping notes together adds notes between them | Drive down, Mix down             |
| Loud playing gets quieter than clean | Full levels out a hot input                     | Level up, or less gain before it |

## Limits

- The tests use sines and generated noise. This page has no record of a listening check or a hardware measurement.
- Classic keeps its folded tones on purpose, so older presets do not change.

## Technical details

- **Bundle:** `oxidal-fuzz.lv2`; binary `oxidal_fuzz.so`.
- **URIs:** `urn:oxidal:plugin:fuzz#mono` and `#stereo`.
- **Source:** `crates/oxidal-fuzz`; original code and no third-party DSP.
- **References:** `crates/oxidal-fuzz/REFERENCES.md`.
