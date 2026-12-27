<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Wah

Oxidal Wah is an original Rust LV2 resonant filter with Position, Resonance,
Range and Mix controls. It provides mono and stereo bundles and is intended to
sit before drive or amp processing. Its controls are ordinary LV2 values, so a
scene can recall them like any other rig block.

A scene holds its position until you change it. For a moving wah, move Position while playing or switch between Heel, Mid and Toe scenes. In Wah Cellar, Heavy is dry, Wah selects 35% and Open selects 80%. A Mix of zero leaves the signal dry even when the block is present.

At the default Range, Position moves the centre from 350 Hz to 2.2 kHz on a logarithmic scale. Higher Resonance narrows the band. The filter tracks the sample rate. Re-run Even out after changing a wah sound.

- **Bundle:** `oxidal-wah.lv2`; binary `oxidal_wah.so`; no added latency.
- **URIs:** `urn:oxidal:plugin:wah#mono` and `#stereo`.
- **Source:** `crates/oxidal-wah`; original code and no third-party DSP.
- **References:** `crates/oxidal-wah/REFERENCES.md`.
