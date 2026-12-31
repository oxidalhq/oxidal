# Sources and references — Oxidal Wah

Oxidal Wah is original code. It does not copy a commercial pedal, recording,
component model or third-party DSP source.

| Part               | Method                                                                     | Source                                                                | Oxidal choice                                                       |
| ------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Resonant filter    | State-variable low, band and high update; the band output is the wah voice | Zavalishin, _The Art of VA Filter Design_, state-variable filters [1] | Trapezoidal integration keeps both states bounded at high resonance |
| Position and range | Controls map to a logarithmic centre frequency                             | Zölzer, _DAFX_, filter effects [2]                                    | Bounds and control curve were chosen for Oxidal                     |
| Resonance and mix  | Feedback controls the peak; output is linearly blended with dry input      | State-variable filter definition [1] and linear interpolation         | Limits were chosen to keep the tested output finite                 |
| Vocal voice        | Peak level held steady while the band widens from heel to toe              | Measured wah responses in [3] and [4]                                 | A smooth curve of our own, not fitted to either measured unit       |
| Loud notes         | Soft rounding of the band output                                           | [3] reports smooth saturation; the curve is the common `x/sqrt(1+x²)` | Rounds gently, and only in the Vocal voice                          |
| Touch              | Pick level compared with a slower average, then attack and release         | Envelope followers and filter effects in _DAFX_ [2]                   | The comparison makes it respond alike to quiet and loud guitars     |
| Sweep              | A raised cosine along the pedal's travel, free or in time                  | Low-frequency modulation in _DAFX_ [2]                                | Starts from Position when the wah is switched on                    |

## References

1. V. Zavalishin, _The Art of VA Filter Design_, revision 2.1.0, 2018. <https://www.native-instruments.com/fileadmin/ni_media/downloads/pdf/VAFilterDesign_2.1.0.pdf>
2. U. Zölzer (ed.), _DAFX: Digital Audio Effects, 2nd edition_, Wiley, 2011. <https://doi.org/10.1002/9781119991298>
3. M. Holters and U. Zölzer, "Physical Modelling of a Wah-wah Effect Pedal as a Case Study for Application of the Nodal DK Method to Circuits with Variable Parts", _Proceedings of the 14th International Conference on Digital Audio Effects_, 2011. <https://dafx.de/paper-archive/details/hR2kI9NQ8b1kjRgzxNk0pw>
4. R. Osiol, project report on a measured wah circuit, Physics 406, University of Illinois, 2012. <https://courses.physics.illinois.edu/phys406/sp2017/Student_Projects/Spring12/Robert_Osiol_P406_Project_Report_Sp12.pdf>
