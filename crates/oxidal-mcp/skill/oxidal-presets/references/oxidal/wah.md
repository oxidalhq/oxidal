<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Wah

Oxidal Wah is an original Rust LV2 wah. It can open with your picking, rock up
and down by itself, or stay where you put it. It has mono and stereo versions and
belongs before drive and the amp. Every control is an ordinary LV2 value, so a
scene can recall it like any other block on the rig.

You do not need an expression pedal. A scene can turn Mix up on a wah that
already moves.

## Movement

| Movement | What it does                                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pedal    | The wah stays at Position until you or a scene change it. This is the default, and older presets keep it.                                        |
| Touch    | Each note opens the wah and lets it close again. It listens to how hard you pick compared with the moment before, so input level matters little. |
| Sweep    | The wah rocks up and down by itself. It starts from Position each time the wah is switched on.                                                   |

Depth sets how far Touch and Sweep move from Position, in percent of the pedal's
travel. A negative Depth moves toward the heel instead. A sweep that would pass
the end of the travel stops there.

## Controls

| Control       | Range             | Default | What it does                                                     |
| ------------- | ----------------- | ------- | ---------------------------------------------------------------- |
| Position      | 0 to 100 %        | 50      | Heel to toe. With Touch and Sweep, where the movement starts     |
| Resonance     | 0 to 100 %        | 45      | Narrows the band                                                 |
| Range         | 0 to 100 %        | 75      | How far heel and toe are apart                                   |
| Mix           | 0 to 100 %        | 100     | Dry to wah. Zero leaves the signal dry                           |
| Movement      | Pedal/Touch/Sweep | Pedal   | See above                                                        |
| Voice         | Classic/Vocal     | Classic | The first version of the filter, or the stronger, more vocal one |
| Depth         | -100 to 100 %     | 60      | How far the wah moves                                            |
| Sensitivity   | 0 to 100 %        | 50      | How easily picking opens the wah in Touch                        |
| Attack        | 1 to 500 ms       | 10      | How fast it opens in Touch                                       |
| Release       | 20 to 2000 ms     | 150     | How fast it closes in Touch                                      |
| Rate          | 0.05 to 10 Hz     | 1       | How often it rocks in Sweep                                      |
| Sync to tempo | Off/On            | Off     | Sweep follows the tempo instead of Rate                          |
| Tempo         | 40 to 240 BPM     | 120     | Filled by the device while Sync is on                            |
| Division      | Note values       | 1/4     | Length of one full sweep, heel to toe and back                   |

## Voices

At the default Range, Position moves the centre from 350 Hz to 2.2 kHz on a
logarithmic scale. The filter tracks the sample rate.

| At Resonance 50     | Classic         | Vocal                       |
| ------------------- | --------------- | --------------------------- |
| Peak level          | +4.5 dB         | +9 dB                       |
| Sharpness (Q)       | 2.9 all the way | 8 at the heel, 2 at the toe |
| Loudness beside dry | About 4 dB less | About the same              |
| Very loud notes     | Stay clean      | Round off softly            |

Vocal is narrow and dark at the heel and wide and bright at the toe, as measured
wah pedals are. Loudness is an average over several dry guitar takes. It depends
on what you play.

## Setting it up

- **Funk strums:** Vocal, Touch, Position 15, Depth 65, Attack 8 ms, Release 140 ms.
- **Lead notes:** Vocal, Touch, Position 28, Depth 55, Attack 15 ms, Release 250 ms.
- **Slow rocking:** Vocal, Sweep, Position 15, Depth 65, Rate 1.1 Hz, or turn on Sync.
- **Held in place:** Pedal, or a Depth of 0.

If Touch opens too often, lower Sensitivity. If it never closes, shorten Release.
After heavy distortion the picking is flattened, so Touch moves less there. Put
the wah before the drive when you can.

Movement and Voice can change with a scene, but the smoothest scenes set them once
for the whole preset and change only Mix, Position and Depth. In Wah Cellar, Heavy
is dry, Wah starts at 10% and Open starts at 45%.

Check scene levels with Even out after changing a wah sound.

## Technical details

- **Bundle:** `oxidal-wah.lv2`; binary `oxidal_wah.so`; no added latency.
- **URIs:** `urn:oxidal:plugin:wah#mono` and `#stereo`.
- **Older presets:** a preset without the newer controls loads as Pedal and Classic, and gives the same samples as before.
- **Source:** `crates/oxidal-wah`; original code and no third-party DSP.
- **References:** `crates/oxidal-wah/REFERENCES.md`.
