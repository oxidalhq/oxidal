<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Oxidal Pitch sources

- [TONE3000 v0.0.14](https://github.com/tone-3000/tone3000-plugin/tree/v0.0.14/plugin), MIT. The Rust core adapts the correlation search, cubic delay taps, onset detector and crossfades from `src/PitchShift.cpp` and `include/PitchShift.h`. The [comparison build](../../native/pitch/CMakeLists.txt) verifies both hashes.
- [Original LV2 adapter](../../native/pitch/NOTICE) for port order and parameter semantics.
- Smooth chords, Keep tone and Glide are original Oxidal additions to the ported engine.
  - The pick detector watches bright energy, one of the approaches compared in Bello and others, [A Tutorial on Onset Detection in Music Signals](https://doi.org/10.1109/TSA.2005.851998), IEEE Transactions on Speech and Audio Processing 13(5), 2005. Its comparison with the pulses of a low string comes from Oxidal's own measurements.
  - The tone correction uses first-order sections made with the [bilinear transform](https://ccrma.stanford.edu/~jos/pasp/Bilinear_Transformation.html), Julius O. Smith III, Physical Audio Signal Processing, 2010.
- The Rust crossover uses two cascaded Butterworth sections with trapezoidal integration. The smoothing ramps and filters use no JUCE code. See the [control and timing guide](../../docs/native-pitch.md).
