<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Sources and references — Oxidal Gate

Oxidal Gate's code was written for Oxidal. It contains no source code from another plugin or DSP library. We found no free paper with full equations for a guitar gate, so the published sources cover the parts below and the rest is marked as Oxidal's own.

| Part                            | Method                                                                                                        | Source                                                                                                               | Oxidal choice                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Peak level                      | The absolute value of each sample                                                                             | Giannoulis, Massberg and Reiss [1], peak sensing, p. 400                                                             | The highest value of all channels, so both sides open and close together                                               |
| Two thresholds                  | The gate opens at one level and closes at a lower one, so a level near the threshold does not make it chatter | White [2], "Hold Time & Hysteresis": the opening threshold is a few dB above the closing one. In words, no equations | 6 dB apart, as in Oxidal's own guitar input gate                                                                       |
| Listening window and Hold       | Close only after the level has stayed low for a set time                                                      | White [2], "Hold Time & Hysteresis": a hold time keeps a gate from reacting to single cycles of a low note           | Counting samples under the closing level, and a 17 ms window: one cycle of 61.7 Hz lasts 16.2 ms                       |
| Depth                           | A closed gate turns the sound down by a set amount instead of muting it                                       | White [2], "The Range Control"                                                                                       | 0 to 90 dB                                                                                                             |
| Opening and closing             | A one-pole smoother that uses one time constant when opening and another when closing                         | Giannoulis, Massberg and Reiss [1]: equations 5 to 7, p. 401, and the switched coefficient of equation 16, p. 403    | The paper describes a compressor's level detector. Using it for a gate's gain is our own, and so is the 0.2 ms opening |
| Gain moved in decibels          | Smooth the gain in decibels, then turn it into a factor                                                       | Giannoulis, Massberg and Reiss [1], smoothing in the log domain, p. 405                                              | The gain settles on its goal once it is within 0.001 dB, so an open gate leaves the samples unchanged                  |
| Rumble filter, detector only    | One-pole low-pass taken away from the input                                                                   | Smith [3], "One-Pole"                                                                                                | 40 Hz corner. Shared with other effects as `OnePole` in `oxidal-dsp`. The sound itself is not filtered                 |
| Control ranges and start closed | None                                                                                                          | Oxidal's own                                                                                                         | All ranges and defaults, and starting closed                                                                           |

The timing, the steady low note, the fading note and the click test are in `tests/gate.rs`.

## References

1. D. Giannoulis, M. Massberg and J. D. Reiss, "Digital Dynamic Range Compressor Design—A Tutorial and Analysis", _Journal of the Audio Engineering Society_, vol. 60, no. 6, pp. 399–408, 2012. <https://aes2.org/publications/elibrary-page/?id=16354>. Free copy from the author's page: <https://web.archive.org/web/20131125085927id_/http://www.eecs.qmul.ac.uk:80/~josh/documents/GiannoulisMassbergReiss-dynamicrangecompression-JAES2012.pdf>
2. P. White, "Advanced Gating Techniques: Part 1", _Sound on Sound_, April 2001. <https://www.soundonsound.com/techniques/advanced-gating-techniques-part-1>
3. J. O. Smith, _Introduction to Digital Filters with Audio Applications_, W3K Publishing, 2007, "One-Pole". <https://ccrma.stanford.edu/~jos/filters/One_Pole.html>
