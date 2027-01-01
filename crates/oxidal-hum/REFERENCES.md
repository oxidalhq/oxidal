<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Sources and references — Oxidal Hum

Oxidal Hum's code was written for Oxidal. It contains no source code from another plugin or DSP library. The canceller comes from one paper. Learning only in quiet moments, following the frequency, choosing 50 or 60 Hz and the fade are Oxidal's own.

| Part                       | Method                                                                                         | Source                                                                             | Oxidal choice                                                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Following one tone         | Two weights, on a cosine and a sine, are corrected by the remaining sound: `w += 2 mu e x`     | Widrow et al. [1], section VI, Fig. 6 and equations 50 to 52, p. 1699              | The paper takes the cosine from the mains socket. Here it comes from our own oscillator, with amplitude 1                                  |
| Why it removes the tone    | The canceller is a notch with zeros on the unit circle. Its width is `mu C^2 Omega / pi`       | Widrow et al. [1], equations 64 and 65, p. 1699, and 68, p. 1700                   | The width between half-power points is 1 / (pi T) Hz for a time constant T. T grows from 0.02 to 0.3 s, which ends at 1.1 Hz               |
| Many tones                 | Two weights for each sinusoid                                                                  | Widrow et al. [1], p. 1701, left column                                            | 32 multiples of one frequency, always all heard; `harmonics` sets how many are subtracted                                                  |
| Weights turn when off tune | A constant frequency difference makes the weights move in a circle at the difference frequency | Widrow et al. [1], p. 1700, text and footnote 12                                   | The paper describes the effect. Using it to correct the frequency is our own, see below                                                    |
| How far the mains strays   | Standard deviations of 12 to 133 mHz in twelve grids                                           | Rydin Gorjão et al. [2], Supplementary Table II (page 16 of the arXiv copy)        | A search range of 0.5 Hz on each side, used up to 0.45 Hz                                                                                  |
| How fast the mains moves   | Change of frequency each hour in Continental Europe, nearly all within 2 mHz per second        | Rydin Gorjão et al. [2], Fig. 6 e to h, p. 7 of the arXiv copy, read from the plot | 2 mHz per second as the assumed drift. Smaller grids can be faster                                                                         |
| Level filters              | One-pole low-pass, and the input minus it as a high-pass                                       | Smith [3], "One-Pole"                                                              | 40 Hz and twice 1 kHz, only on the copies whose levels are compared. Shared as `OnePole` in `oxidal-dsp`. The sound itself is not filtered |
| Learning only in quiet     | None                                                                                           | Oxidal's own                                                                       | Learning stops at the first sample over Threshold, and starts after 20 ms under it: longer than one cycle of 61.7 Hz                       |
| All else                   | None                                                                                           | Oxidal's own                                                                       | The sections below, the control ranges and the defaults                                                                                    |

## Oxidal's own working

**Following the frequency.** If the mains is off by `d` Hz, multiple `k` turns by `2 pi k d` radians each second. In a step of 10 ms the weights move from `(a, b)` to `(c, e)`, which is a turn of `(b c - a e) / (a^2 + b^2)` radians. Noise is about equal on all multiples, so the least-squares answer is `d = sum(k (b c - a e)) / (2 pi step sum(k^2 (a^2 + b^2)))`. The weights answer with time constant T. Correcting the frequency with gain `1 / (2 T)` gives the second-order loop `T s^2 + s + 1 / (2 T)`, with a damping of 0.71.

**Fading an old estimate.** Suppose the frequency may be wrong by `u` and drifts by `r` each second. After `t` seconds the phase of multiple `k` may be wrong by `p = 2 pi k (u t + r t^2 / 2)`. Taking away the share `g` of a tone whose phase is wrong by `q` leaves the power `1 - 2 g cos(q) + g^2`. Over all `q` from `-p` to `p` the worst case is `q = p`, and `g = cos(p)` makes that smallest: `sin(p)^2`, never more than 1. At a quarter of a cycle the share is 0. With `u` = 3 mHz plus the last measured error, and `r` = 2 mHz per second, the mains itself reaches 0 after 14.4 s and multiple 16 after 2.7 s. This holds only while the hum itself stays the same and the mains keeps within `r`.

**Is it hum?** All of these must hold: the part left is under 70% of the power; no multiple has fallen below its own 0.2 s average by more than 5% of the total; the frequency is steady within 30 mHz; the first three multiples hold at least 1% of the hum. New hum needs 0.6 s of listening. Hum no more than twice as strong as the known one needs 0.2 s. Of 50 and 60 Hz, the one that leaves less is used.

**Letting go.** In quiet, let `y` be what is subtracted and `x` the sound. Subtracting adds power when `sum(x y) < sum(y y) / 2`. Then the estimate is dropped and learning starts afresh.

**Taking over.** The new oscillator has another phase. The weights in use are turned by the difference first, so the subtracted sound has no step. All changes then glide with a time constant of 20 ms.

**Chosen by measuring.** The 5%, 70%, 1%, 30 mHz, 0.5 s and 0.6 s values were set with generated hum, ringing notes and hiss. They are not from a source.

The measurements are in `tests/hum.rs`. The fixed notch in that file is equation 64 of [1].

## References

1. B. Widrow, J. R. Glover, J. M. McCool, J. Kaunitz, C. S. Williams, R. H. Hearn, J. R. Zeidler, E. Dong and R. C. Goodlin, "Adaptive Noise Cancelling: Principles and Applications", _Proceedings of the IEEE_, vol. 63, no. 12, pp. 1692–1716, December 1975. <https://doi.org/10.1109/PROC.1975.10036>. Free copy from the first author's page: <https://isl.stanford.edu/people/widrow/papers/j1975adaptivenoise.pdf>
2. L. Rydin Gorjão, R. Jumar, H. Maass, V. Hagenmeyer, G. C. Yalcin, J. Kruse, M. Timme, C. Beck, D. Witthaut and B. Schäfer, "Open database analysis of scaling and spatio-temporal properties of power grid frequencies", _Nature Communications_, vol. 11, article 6362, 2020. <https://doi.org/10.1038/s41467-020-19732-7>. The pages above are those of the authors' copy: <https://arxiv.org/abs/2006.02481>
3. J. O. Smith, _Introduction to Digital Filters with Audio Applications_, W3K Publishing, 2007, "One-Pole". <https://ccrma.stanford.edu/~jos/filters/One_Pole.html>
