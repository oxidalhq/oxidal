<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Fuzz

Oxidal Fuzz is an original Rust LV2 fuzz with a clean blend, in mono and stereo.
It belongs before an amp or capture. Scenes can change every control.

| Control | Range        | Default | What it does                                                            |
| ------- | ------------ | ------- | ----------------------------------------------------------------------- |
| Drive   | 0 to 100 %   | 55      | How hard the signal is clipped                                          |
| Tone    | 0 to 100 %   | 55      | Dark to bright. In Classic, 0 is silent                                 |
| Mix     | 0 to 100 %   | 75      | Clean to fuzz                                                           |
| Level   | -24 to +6 dB | 0       | Output level                                                            |
| Voice   | Classic/Full | Classic | The first version, or the newer and smoother one                        |
| Bias    | 0 to 100 %   | 25      | Full voice only. Higher values cut off quiet notes, so they sputter out |

## Voices

- **Classic** is the first version. Older presets keep it, and it gives the same samples as before. Most of its Drive is used up in the first few percent, and it is much louder than the clean signal.
- **Full** spreads Drive over the whole knob and holds the loudness within about 3 dB from end to end. High notes and bends have far less of the harsh, off-key sound that digital clipping adds. Tone sounds alike at every sample rate.

Changing Voice fades over a few milliseconds. Full is about 14 dB quieter than Classic at the default Drive, so check scene levels with Even out after changing it.

- **Bundle:** `oxidal-fuzz.lv2`; binary `oxidal_fuzz.so`; no added latency.
- **URIs:** `urn:oxidal:plugin:fuzz#mono` and `#stereo`.
- **Source:** `crates/oxidal-fuzz`; original code and no third-party DSP.
- **References:** `crates/oxidal-fuzz/REFERENCES.md`.
