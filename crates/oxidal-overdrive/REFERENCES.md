<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Sources and references — Oxidal Overdrive

Oxidal Overdrive's code was written for Oxidal. It contains no source code from another plugin or DSP library, and no values taken from a pedal. The first source below studies commercial units. Only its general structure is used here: none of its component values, corner frequencies or measured curves.

| Part                               | Method                                                                                                 | Source                                                                                                                                                | Oxidal choice                                                                                                                                                                               |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Structure                          | Filter, clip, filter. A high-passed and clipped copy is added to the input, then a tone filter follows | Yeh, Abel and Smith [1]: filters before and after a saturating curve, section 1; the sum, first paragraph of section 4 and equation 23 in section 4.2 | One clip, and the corner and gain values below                                                                                                                                              |
| Clip curve                         | `x / √(1 + x²)`, the shared `soft_clip`                                                                | Oxidal's own choice                                                                                                                                   | It bends from the smallest signal on, so harmonics start weak and grow gradually. It is the same on both sides, so it adds odd harmonics and no offset. Its average has a short closed form |
| Averaged clip                      | The average of the curve between two inputs instead of its value at one                                | Shared with Oxidal Fuzz, see [its references](../oxidal-fuzz/REFERENCES.md). Worked out below                                                         | The clean part is averaged over the same two inputs, so both stay in step                                                                                                                   |
| Oversampling                       | Raise the rate, low-pass, clip, low-pass, lower the rate                                               | Kahles, Esqueda and Välimäki [2], section 1 and figure 2, p. 441                                                                                      | 4 times up to 70 kHz, 2 times above. The paper tests 8 times with a hard clip, and says in section 4, p. 447, that 2 or 4 may do for gentler curves. We measured ours, see below            |
| Low-passes around the clip         | Butterworth, fourth order up and sixth order down                                                      | Smith [3], "Butterworth Lowpass Poles and Zeros": pole angles `(2k + 1)π / 2N`. A pole pair at angle θ has Q `1 / (2 sin θ)`                          | 12 kHz corner: three octaves above the highest fretted note (1319 Hz), and low enough to stop most folding at 44.1 kHz                                                                      |
| Second-order sections              | State-variable filter                                                                                  | Simper [4], "Algorithm for low, band, high, notch, and peak with bounded terms", p. 6                                                                 | Shared as `StateVariable` in `oxidal-dsp`                                                                                                                                                   |
| Body, Tone, top and offset filters | One-pole low-pass, or the input minus it                                                               | Smith [3], "One-Pole"                                                                                                                                 | Shared as `OnePole` in `oxidal-dsp`. Corners are explained below                                                                                                                            |
| Loudness match                     | Drive turns the sum down by a fixed amount for each setting                                            | Oxidal's own, worked out below                                                                                                                        | Matched to Oxidal's test phrase                                                                                                                                                             |
| Ranges and defaults                | None                                                                                                   | Oxidal's own                                                                                                                                          | See below                                                                                                                                                                                   |

## Working

**Averaged clip.** `√(1 + x²)` has the slope `x / √(1 + x²)`. So the curve's average from `a` to `b` is `(√(1 + b²) − √(1 + a²)) / (b − a)`. Multiplying top and bottom by the sum of the two roots gives `(a + b) / (√(1 + a²) + √(1 + b²))`. Nothing is divided by `b − a`, so equal inputs need no special case.

**Ceiling.** The clipped copy is `c · clip(g · h / c)`, where `h` is the high-passed input, `g` the gain from Drive and `c` is 0.2. That is the peak level we assume for a hard pick. Louder peaks rise out of the clipped copy and stay clean. With 0.1 that already happened to normal notes at medium Drive.

**Loudness match.** The output is multiplied by `1.55 · u / (u + c · clip(g · u / c))`. For a tone of peak level `u` this undoes most of what Drive adds. `u` is 0.015, near the average (RMS) level of Oxidal's test phrase at its usual −18 dB peak. Of 0.01, 0.015, 0.02, 0.04 and 0.06 it kept that phrase's loudness steadiest. The factor 1.55 sets the phrase about as loud as it went in, and was found by measuring.

**Corners.**

- Body moves the high-pass evenly in octaves from 480 Hz to 60 Hz. At 60 Hz all of a guitar in standard tuning is driven, because its low E is 82 Hz. At 480 Hz the low E loses 15 dB before the clip.
- Tone tilts around 700 Hz, just above the twelfth fret of the high E string (659 Hz). It gives the treble half of its value and takes the other half from the bass, so it changes loudness less.
- A fixed low-pass at 5 kHz, two octaves above the highest fretted note, rounds off the clip's top harmonics.
- The offset filter is at 20 Hz, two octaves under the low E.

**Delay.** At low frequencies a section delays by `1 / (2π · f · Q)`. The five sections together give 6.48 / (2π · 12000 Hz) = 0.086 ms: 3.8 samples at 44.1 kHz, 4.1 at 48 kHz and 8.2 at 96 kHz. The clean part is delayed alike.

The harmonics, loudness, stray tones, click test and the rest are in `tests/overdrive.rs`.

## References

1. D. T. Yeh, J. S. Abel and J. O. Smith, "Simplified, Physically-Informed Models of Distortion and Overdrive Guitar Effects Pedals", _Proceedings of the 10th International Conference on Digital Audio Effects (DAFx-07)_, Bordeaux, 2007. <https://ccrma.stanford.edu/~dtyeh/papers/yeh07_dafx_distortion.pdf>
2. J. Kahles, F. Esqueda and V. Välimäki, "Oversampling for Nonlinear Waveshaping: Choosing the Right Filters", _Journal of the Audio Engineering Society_, vol. 67, no. 6, pp. 440–449, 2019. <https://doi.org/10.17743/jaes.2019.0012>. Free copy: <https://acris.aalto.fi/ws/portalfiles/portal/34665796/ELEC_Kahles2019_Oversampling_JAES.pdf>
3. J. O. Smith, _Introduction to Digital Filters with Audio Applications_, W3K Publishing, 2007. "One-Pole": <https://ccrma.stanford.edu/~jos/filters/One_Pole.html>. "Butterworth Lowpass Poles and Zeros": <https://ccrma.stanford.edu/~jos/filters/Butterworth_Lowpass_Poles_Zeros.html>
4. A. Simper, "Solving the continuous SVF equations using trapezoidal integration and equivalent currents", Cytomic, 2013, corrected 2016. <https://cytomic.com/files/dsp/SvfLinearTrapOptimised2.pdf>
