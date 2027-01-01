<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Sources and references — Oxidal Compressor

Oxidal Compressor's code was written for Oxidal. It contains no source code from another plugin or DSP library. The sources below are the pages that were read for each part. The last column says what is Oxidal's own.

| Part                         | Method                                                                                 | Source                                                                                                                              | Oxidal choice                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Measure the input            | Feed-forward control: the gain comes from the input, not from the output               | Giannoulis, Massberg and Reiss [1], section 3.1, p. 403, and the recommended design, p. 406. Stikvoort [2], figure 5.7, pp. 185–186 | None                                                                          |
| Peak level                   | The absolute value of each sample, with no filter after it                             | Giannoulis, Massberg and Reiss [1], peak sensing, p. 400, and equation 23, p. 405. Stikvoort [2], figure 5.10, p. 188               | The louder side counts. Stikvoort adds both sides instead                     |
| One gain for both sides      | One control signal multiplies left and right                                           | Stikvoort [2], figure 5.8, pp. 186–187                                                                                              | None                                                                          |
| Ratio and knee               | A curve in decibels with a quadratic bend around the threshold                         | Giannoulis, Massberg and Reiss [1], equation 4, p. 401. Above the knee it is equation 19, p. 403                                    | The knee is 10 dB wide                                                        |
| Attack and release           | A peak hold that lets go at the release speed, then a one-pole lag at the attack speed | Giannoulis, Massberg and Reiss [1], equation 17, p. 403: the smooth, decoupled peak detector, recommended on p. 406                 | Ranges and defaults                                                           |
| Time constants               | The smoother's coefficient comes from the time to cover 63% of a step                  | Giannoulis, Massberg and Reiss [1], equations 5 to 7, p. 401                                                                        | None                                                                          |
| Release measures longer      | Attack adds to Release in this detector, so the whole takes about Release plus Attack  | Giannoulis, Massberg and Reiss [1], p. 402 and figure 5, p. 403                                                                     | Left as it is and stated in the docs                                          |
| Smoothing in decibels        | The gain reduction is smoothed in decibels, after the curve                            | Giannoulis, Massberg and Reiss [1], equation 23, p. 405                                                                             | None                                                                          |
| Default times                | Release about ten times as long as attack gives a steadier gain                        | Stikvoort [2], p. 185: an order of magnitude                                                                                        | 10 ms and 150 ms                                                              |
| Make-up gain                 | A constant gain in decibels after the reduction                                        | Giannoulis, Massberg and Reiss [1], equation 1, p. 400                                                                              | It goes through the same smoothing as the reduction. See "Make-up gain" below |
| A level that does not change | A chosen reference level passes at its own level                                       | Stikvoort [2], equations 5.4 to 5.7, p. 192, with line level as the reference                                                       | The reference is a peak of −25 dBFS. See "Make-up gain" below                 |
| Detector low cut             | A filter before the detector keeps offset from disturbing it                           | Stikvoort [2], pp. 187–188: a 15 Hz filter in the sound's own path                                                                  | 100 Hz, and only the detector hears it. See "Detector low cut" below          |
| Low-cut filter               | A one-pole low-pass taken away from the input                                          | Smith [3], "One-Pole"                                                                                                               | Shared with other effects as `OnePole` in `oxidal-dsp`                        |
| Amount and Mix               | None                                                                                   | Oxidal's own                                                                                                                        | See "Amount" below. Mix is a plain blend with the dry sound                   |

## Worked out by Oxidal

**Amount.** The threshold is −12 dB at the lowest Amount and falls by 0.3 dB for each percent, to −42 dB. The bend starts 5 dB lower, at −17 dB for the lowest Amount. That is just above a hard strum, which Oxidal's input setup places at −18 dB ([audio.md](../../docs/audio.md)). Low settings therefore hardly touch the guitar. At exactly 0 the blend goes to dry, so the samples pass unchanged even above full scale.

**Make-up gain.** It is the reduction that equation 4 gives for a steady −25 dB peak. That level comes out as it went in, at every Amount and Ratio. At the defaults the threshold is −24 dB, so the level is 1 dB under it and the make-up is (1 − 1/4) × (−1 + 5)² / 20 = 0.6 dB. The most it can be is (1 − 1/20) × 17 = 16.2 dB. The value −25 was chosen by measuring: −24 raised test chords by 2.3 dB at Amount 100 and −25 raises them by 1.6 dB.

The detector smooths the reduction less the make-up gain. Taking the same number away from the input and both stored values leaves equation 17 unchanged, so a steady setting gives the same result as equation 1. When Amount moves, both parts move together. The level then does not dip while the release catches up.

**Detector low cut.** A one-pole low cut at 100 Hz turns a tone down by 10 × log10(1 + (100 / f)²) dB. Low E (82.4 Hz) is heard 3.9 dB weaker, A (110 Hz) 2.6 dB and high E (330 Hz) 0.4 dB. At Ratio 4 that leaves a low E 2.9 dB louder than an equally strong high note. The corner is a choice, between the two lowest strings.

**Ranges, defaults and the 20 ms glide for knobs** are also Oxidal's own. The glide uses `Smoothed` in `oxidal-dsp`.

The curve, the times, the loudness over Amount, the held low E and the click test are in `tests/compressor.rs`.

## References

1. D. Giannoulis, M. Massberg and J. D. Reiss, "Digital Dynamic Range Compressor Design—A Tutorial and Analysis", _Journal of the Audio Engineering Society_, vol. 60, no. 6, pp. 399–408, 2012. <https://aes2.org/publications/elibrary-page/?id=16354>. Free copy from the author's page: <https://web.archive.org/web/20131125085927id_/http://www.eecs.qmul.ac.uk:80/~josh/documents/GiannoulisMassbergReiss-dynamicrangecompression-JAES2012.pdf>
2. E. F. Stikvoort, _Some Subjects in Digital Audio: Noise Shaping, Sample-Rate Conversion, Dynamic Range Compression and Testing_, PhD thesis, Eindhoven University of Technology, 1992, chapter 5. <https://research.tue.nl/p/file/document/92188493/383771.pdf>, DOI <https://doi.org/10.6100/IR383771>
3. J. O. Smith, _Introduction to Digital Filters with Audio Applications_, W3K Publishing, 2007, "One-Pole". <https://ccrma.stanford.edu/~jos/filters/One_Pole.html>
