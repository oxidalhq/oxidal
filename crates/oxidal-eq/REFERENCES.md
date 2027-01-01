<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# Sources and references — Oxidal EQ

Oxidal EQ's code was written for Oxidal from the equations named here. It contains no source code from another plugin or DSP library. The curves come from the Audio EQ Cookbook [1]. The way each filter runs comes from Simper's paper [2]. Both were read for this effect, and the table names the parts used.

| Part                          | Method                                                                                                                | Source                                                                                                                                   | Oxidal choice                                                                                  |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Bell curve                    | `H(s) = (s² + sA/Q + 1) / (s² + s/(AQ) + 1)`, with `A = 10^(dB/40)`                                                   | Bristow-Johnson [1], section 2, "peakingEQ" and the definition of A. Simper [2], "Bell", p. 16, uses the same curve                      | Two bells                                                                                      |
| Shelf curves                  | `H(s)` of a low and a high shelf. The gain is half its decibels at the set frequency                                  | Bristow-Johnson [1], section 2, "lowShelf" and "highShelf". Simper [2], "Low shelf", p. 21, and "High shelf", p. 26, use the same curves | One of each                                                                                    |
| Shelf slope                   | `1/Q = √((A + 1/A)(1/S − 1) + 2)`. At `S = 1` the shelf is as steep as it can be without a bump                       | Bristow-Johnson [1], section 2, the definition of S and the relation between S and Q                                                     | `S = 1`, so `1/Q = √2` at every gain. There is no slope control                                |
| Bell width                    | `1/Q = 2 sinh(ln 2 / 2 · BW · ω₀ / sin ω₀)`. BW is in octaves, between the two frequencies with half the decibels     | Bristow-Johnson [1], section 2, the definition of BW and the relation between bandwidth and Q for a digital filter                       | The three widths below                                                                         |
| Frequency warping             | `ω₀ = 2πf₀/fs` and the factor `tan(ω₀/2)`, so the set frequency is exact at every sample rate                         | Bristow-Johnson [1], section 2, the bilinear transform with compensation for frequency warping                                           | Frequencies are held under 0.45 of the sample rate. No control reaches that at 44.1 kHz and up |
| Filter structure              | State-variable filter solved with trapezoidal integration. Each state is an equivalent current of a capacitor         | Simper [2], equations 1 to 4, pp. 2–3                                                                                                    | Solved again here for the two states. See "The filter"                                         |
| Bells and shelves from it     | Add up shares of the input, the band signal and the low signal. A shelf also moves the filter's own frequency by `√A` | Simper [2], "Bell", p. 16, "Low shelf", p. 21, and "High shelf", p. 26                                                                   | The shares are worked out below                                                                |
| Safe while the settings move  | Changing frequency, Q and output shares together keeps the filter stable and smooth                                   | Simper [2], p. 31, says this in words, with no proof                                                                                     | The energy limit below is Oxidal's own working                                                 |
| Smoothing                     | One-pole glide that covers `1 − e^(−1/N)` of the distance each time, for a time constant of N                         | Oxidal's own; shared with other effects as `Smoothed` in `oxidal-dsp`                                                                    | 12 ms, as in Oxidal Filter. Gain and Level glide in decibels and frequency in octaves          |
| Straight lines between glides | The glide moves on every 16 frames. Between two of its points, every filter value moves in a straight line            | Oxidal's own                                                                                                                             | 16 frames                                                                                      |
| Bands, ranges and defaults    | Low shelf, two bells, high shelf and Level                                                                            | Oxidal's own                                                                                                                             | All of them. They are starting points and have not been checked by ear                         |
| Input limit                   | Input is held within ±1000, 60 dB over full scale, and a value that is not a number becomes 0                         | Oxidal's own                                                                                                                             | It only keeps a broken block before this one from overflowing the filters                      |

## The three widths

Each width is double the one before. Q follows from the equation above without its `ω₀ / sin ω₀` part, which is close to 1 at low frequencies.

| Width  | Octaves | `1/Q = 2 sinh(0.3466 · BW)` | Q    |
| ------ | ------- | --------------------------- | ---- |
| Narrow | 0.7     | 0.490                       | 2.04 |
| Normal | 1.4     | 1.009                       | 0.99 |
| Wide   | 2.8     | 2.260                       | 0.44 |

## The filter

Equations 3 and 4 of Simper [2], with the capacitor term set to 1, are `0 = g(x − k·v₁ − v₂) − (v₁ − i₁)` and `0 = g·v₁ − (v₂ − i₂)`. Here x is the input, v₁ the band signal, v₂ the low signal, and i₁ and i₂ the states. Put the second into the first:

- `v₁ = (i₁ + g(x − i₂)) / (1 + g(g + k))`
- `v₂ = i₂ + g·v₁`
- Equation 2 of the paper gives the new states: `2v₁ − i₁` and `2v₂ − i₂`.

With `D = s² + ks + 1`, the band signal is `s/D` and the low signal is `1/D`. Each curve's top line is then split into D, s and 1:

- **Bell:** `k = 1/(QA)`. The top is `s² + A²ks + 1 = D + (A² − 1)ks`. Shares: input 1, band `k(A² − 1)`, low 0.
- **Low shelf:** `k = 1/Q`, and g is divided by `√A`. In the shifted s the top is `s² + Aks + A² = D + (A − 1)ks + (A² − 1)`. Shares: input 1, band `k(A − 1)`, low `A² − 1`.
- **High shelf:** `k = 1/Q`, and g is multiplied by `√A`. In the shifted s the top is `A²s² + Aks + 1 = A²D + A(1 − A)ks + (1 − A²)`. Shares: input `A²`, band `kA(1 − A)`, low `1 − A²`.

At 0 dB, A is exactly 1. The input share is then 1 and the others are 0, so the samples pass unchanged.

## Why it stays stable while it moves

Take the energy `E = i₁² + i₂²`. With no input, one frame changes i₁ by `−2g(k·v₁ + v₂)` and i₂ by `2g·v₁`. The sum of the old and new states is `2v₁` and `2v₂`. Multiply and add:

`ΔE = −4g·v₁(k·v₁ + v₂) + 4g·v₁·v₂ = −4gk·v₁²`

This is never above 0 while g and k are positive, and it does not ask that g and k stay the same from frame to frame. So moving the settings cannot add energy to the filter by itself. A filter that stores past samples, such as the cookbook's "Direct Form 1", gives no such limit.

The curves, widths, energy limit, sweeps and clicks are checked in `tests/eq.rs` and `src/eq.rs`.

## References

1. R. Bristow-Johnson, "Audio EQ Cookbook", adapted by R. Toy, W3C Working Group Note, 8 June 2021. <https://www.w3.org/TR/audio-eq-cookbook/>
2. A. Simper, "Solving the continuous SVF equations using trapezoidal integration and equivalent currents", Cytomic, 2013, corrected 2016. <https://cytomic.com/files/dsp/SvfLinearTrapOptimised2.pdf>
