# Sources and references — Oxidal Fuzz

Oxidal Fuzz is original code. It does not copy a commercial pedal, recording or
third-party DSP source.

| Part          | Method                                                           | Source                                                         | Oxidal choice                                                              |
| ------------- | ---------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Waveshaper    | Hyperbolic tangent used as a bounded odd nonlinearity            | Zölzer, _DAFX_, chapter 4, nonlinear processing [1]            | Drive maps to the input multiplier; output is bounded before level control |
| Tone          | One-pole low-pass state blended with the shaped signal           | Smith, _Introduction to Digital Filters_, one-pole filters [2] | The Tone control sets both the bright feed and smoothing coefficient       |
| Mix and level | Linear dry/wet blend followed by decibel-to-amplitude conversion | Definitions of linear interpolation and `10^(dB/20)`           | Ranges and defaults were chosen for Oxidal                                 |
| Full voice    | Averaged clipping between samples, at twice the sample rate      | Parker, Zavalishin and Le Bivic [3]                            | `x / sqrt(1 + x²)` was chosen because its average has a short closed form  |
| Rate change   | Butterworth low-pass sections before and after the clip          | Smith, _Introduction to Digital Filters_ [2]                   | Fourth order up, sixth order down, so no latency has to be reported        |
| Bias          | An offset before the clip, removed after it                      | Zölzer, _DAFX_, chapter 4, asymmetrical clipping [1]           | A square law gives fine control near zero                                  |

## References

1. U. Zölzer (ed.), _DAFX: Digital Audio Effects, 2nd edition_, Wiley, 2011. <https://doi.org/10.1002/9781119991298>
2. J. O. Smith, _Introduction to Digital Filters with Audio Applications_, W3K Publishing, 2007. <https://ccrma.stanford.edu/~jos/filters/>
3. J. D. Parker, V. Zavalishin and E. Le Bivic, "Reducing the Aliasing of Nonlinear Waveshaping Using Continuous-Time Convolution", _Proceedings of the 19th International Conference on Digital Audio Effects_, 2016. <https://dafx.de/paper-archive/details/vem_XXF5qBbfiWOH2RVVAA>
