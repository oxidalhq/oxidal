<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Oxidal Pitch sources

- [TONE3000 v0.0.14](https://github.com/tone-3000/tone3000-plugin/tree/v0.0.14/plugin), MIT. The Rust core adapts the correlation search, cubic delay taps, onset detector and crossfades from `src/PitchShift.cpp` and `include/PitchShift.h`. The [comparison build](../../native/pitch/CMakeLists.txt) verifies both hashes.
- [Original LV2 adapter](../../native/pitch/NOTICE) for port order and parameter semantics.
- The Rust crossover uses two cascaded Butterworth sections with trapezoidal integration. The smoothing ramps and filters use no JUCE code. See the [control and timing guide](../../docs/native-pitch.md).
