# Sources and references — Oxidal Filter

Oxidal Filter's code was written for Oxidal. Its filter equations come from the published papers named here. It contains no source code from another plugin or DSP library.

| Part                  | Method                                                                                             | Source                                                       | Oxidal choice                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------- |
| 12 and 24 dB sections | State-variable filter solved with trapezoidal integration; its high and low outputs                | Simper [1], "Algorithm for low, band, high, notch, and peak" | Shared with other effects as `StateVariable` in `oxidal-dsp`      |
| 6 dB section          | The same trapezoidal integration applied to one capacitor                                          | Simper [1], equations 1 and 2                                | Solved here for one state                                         |
| Flat response         | Butterworth poles, giving section Q of 1 / (2 cos θ): θ = 45° for 12 dB, 67.5° and 22.5° for 24 dB | Smith [2], "Butterworth Lowpass Poles and Zeros"             | The sharper section carries the resonance                         |
| Resonance             | Section Q raised by up to 12 dB                                                                    | `k = 1/Q` in Simper [1]                                      | Limit chosen for Oxidal                                           |
| Slope and on/off fade | Crossfade between two filter states with the curve 3t² − 2t³                                       | Derived here: the curve has no slope at either end           | 10 ms fade and 12 ms glide, checked by the click test in `tests/` |

## References

1. A. Simper, "Solving the continuous SVF equations using trapezoidal integration and equivalent currents", Cytomic, 2013, corrected 2016. <https://cytomic.com/files/dsp/SvfLinearTrapOptimised2.pdf>
2. J. O. Smith, _Introduction to Digital Filters with Audio Applications_, W3K Publishing, 2007. <https://ccrma.stanford.edu/~jos/filters/Butterworth_Lowpass_Poles_Zeros.html>
