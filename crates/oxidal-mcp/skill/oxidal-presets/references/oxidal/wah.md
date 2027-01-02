<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Wah

Oxidal Wah is an original Rust LV2 wah. It can open with your picking, rock up and down by itself, or stay where you put it. You do not need an expression pedal. It has mono and stereo versions and belongs before drive and the amp. Scenes can change every control.

## How it works

One narrow band of the sound is kept and blended with the dry signal by Mix. Moving the centre of that band makes the wah.

```mermaid
flowchart LR
  In --> Level[Pick level, for Touch]
  Level --> Centre[Centre = Position + Depth x movement]
  Sweep[Sweep] --> Centre
  Centre --> Band[Band filter]
  In --> Band
  Band --> Soft[Soft rounding, Vocal only]
  Soft --> Mix
  In -->|dry| Mix --> Out
```

| Movement | What it does                                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pedal    | The wah stays at Position until you or a scene change it. This is the default, and older presets keep it.                                        |
| Touch    | Each note opens the wah and lets it close again. It listens to how hard you pick compared with the moment before, so input level matters little. |
| Sweep    | The wah rocks up and down by itself. It starts from Position each time Sweep is chosen or Mix comes up from 0.                                   |

## Controls

| Control       | Symbol        | Range                  | Default | What it does                                                 |
| ------------- | ------------- | ---------------------- | ------- | ------------------------------------------------------------ |
| Position      | `position`    | 0 to 100 %             | 50      | Heel to toe. With Touch and Sweep, where the movement starts |
| Resonance     | `resonance`   | 0 to 100 %             | 45      | Narrows the band                                             |
| Range         | `range`       | 0 to 100 %             | 75      | How far heel and toe are apart                               |
| Mix           | `mix`         | 0 to 100 %             | 100     | Dry to wah. Zero leaves the signal dry                       |
| Movement      | `movement`    | Pedal/Touch/Sweep      | Pedal   | See above                                                    |
| Voice         | `voice`       | Classic/Vocal          | Classic | The first version, or the stronger, more vocal one           |
| Depth         | `depth`       | -100 to 100 %          | 60      | How far Touch and Sweep move. Negative moves toward the heel |
| Sensitivity   | `sensitivity` | 0 to 100 %             | 50      | How easily picking opens the wah in Touch                    |
| Attack        | `attack`      | 1 to 500 ms            | 10      | How fast it opens in Touch                                   |
| Release       | `release`     | 20 to 2000 ms          | 150     | How fast it closes in Touch                                  |
| Rate          | `rate`        | 0.05 to 10 Hz          | 1       | How often it rocks in Sweep                                  |
| Sync to tempo | `sync`        | Off/On                 | Off     | Sweep follows the tempo instead of Rate                      |
| Tempo         | `bpm`         | 40 to 240 BPM          | 120     | Filled by the device while Sync is on                        |
| Division      | `division`    | 4 bars to 1/16 triplet | 1/4     | Length of one full sweep, heel to toe and back               |

- **Position and Depth add up, and the travel ends at 0 and 100.** Position 50 with Depth 60 reaches the toe early and waits there. Keep the sum at 100 or less for a full movement.
- **Range** sets the toe. The heel is always 350 Hz. The toe is 730 Hz at Range 0, 1.5 kHz at 50, 2.2 kHz at 75 and 3.2 kHz at 100. Position moves evenly in octaves.
- **Sensitivity** sets how far a pick must stand out. At 50 a steady sound keeps the wah about a tenth open, and a pick about 8 dB over the recent average opens it fully. At 100 a steady sound holds it almost fully open. These figures are calculated from the code.
- **Attack, Release and Sensitivity** only matter in Touch. Rate, Sync, Tempo and Division only matter in Sweep.

## Voices

| At Resonance 50     | Classic         | Vocal                       |
| ------------------- | --------------- | --------------------------- |
| Peak level          | +4.5 dB         | +9 dB                       |
| Sharpness (Q)       | 2.9 all the way | 8 at the heel, 2 at the toe |
| Loudness beside dry | About 4 dB less | About the same              |
| Very loud notes     | Stay clean      | Round off softly            |

Vocal is narrow at the heel and wide at the toe, as measured wah pedals are. Its peak stays at +9 dB at every Resonance. Loudness is an average over several dry guitar takes and depends on what you play.

## Setting it up

- **Funk strums:** Vocal, Touch, Position 15, Depth 65, Attack 8 ms, Release 140 ms.
- **Lead notes:** Vocal, Touch, Position 28, Depth 55, Mix 60, Attack 15 ms, Release 250 ms.
- **A lead sound with wah on it:** copy the lead scene, then change only the wah. Keep Mix near 60, so the lows of the lead sound stay. At Mix 100 only the band is left and a high-gain amp sounds thin.
- **Slow rocking:** Vocal, Sweep, Position 15, Depth 65, Rate 1.1 Hz, or turn on Sync.
- **Held in place:** Pedal, or a Depth of 0.

## Input level and place in the chain

- **Before drive and the amp:** the normal place. The drive then clips hardest around the wah's peak, and Touch hears real picking.
- **After heavy distortion:** the picking is flattened, so Touch moves less. Sweep and Pedal still work.
- **After Sustain, a compressor or Swell:** they also flatten or hide the pick. Put Wah before them if Touch is used.
- **Before delay and reverb:** after them, tails move with the wah, and Touch reacts to repeats.
- Touch hardly reacts to sound below about -50 dBFS, so a very quiet input may not open it.

## Mono, stereo, delay and scenes

- Stereo moves both sides together, following the louder side. Each side keeps its own sound.
- It reports no latency. There is no tail.
- Touch, Sweep and Vocal glide every setting with a 10 ms time constant. A wah in Pedal with Classic does not: it takes new values at once. A scene still moves them over the preset's fade, once per audio block, but a large live or MIDI jump can click.
- The smoothest scenes set Movement and Voice once for the whole preset and change only Mix, Position and Depth. In Wah Cellar, Heavy is dry, Wah starts at 10% and Open starts at 45%.
- Check scene levels with Even out after changing a wah sound.

## When to choose it

- **Choose it** for funk strums, talking leads, or a fixed midrange peak that cuts through.
- **Choose Oxidal Motion instead** for phaser, vibe or other sweeps that do not follow picking.
- **Choose Oxidal Filter instead** for fixed tone shaping without a strong peak.
- **Choose Oxidal Echo in Filter mode instead** to sweep only the repeats. See Oxidal Echo.

## Checking a rig

| What the player notices             | Likely cause                            | Change first                          |
| ----------------------------------- | --------------------------------------- | ------------------------------------- |
| The wah does not move               | Movement is Pedal, or Depth is 0        | Movement to Touch or Sweep            |
| Touch hardly opens                  | Drive or compression comes first        | Move Wah earlier, then Sensitivity up |
| Touch opens too often or stays open | Sensitivity is high, or Release is long | Sensitivity down, then Release down   |
| It sticks at the toe                | Position plus Depth is over 100         | Position down                         |
| Thin sound, no lows                 | Only the band is left at Mix 100        | Mix down to about 50 to 65            |
| Piercing notes                      | Strong peak high up, pushed into drive  | Position or Range down, then Mix down |
| Volume drops when Wah comes in      | Classic is quieter than dry             | Voice to Vocal, or Even out           |
| Sweep is out of time                | Sync is off, or Division is wrong       | Sync on, then Division                |

## Limits

- It is not a model of one particular pedal.
- The tests use synthetic plucks and sines. This page has no record of a listening check or a hardware measurement.

## Technical details

- **Bundle:** `oxidal-wah.lv2`; binary `oxidal_wah.so`.
- **URIs:** `urn:oxidal:plugin:wah#mono` and `#stereo`.
- **Older presets:** a preset without the newer controls loads as Pedal and Classic, and gives the same samples as before.
- **Source:** `crates/oxidal-wah`; original code and no third-party DSP.
- **References:** `crates/oxidal-wah/REFERENCES.md`.
