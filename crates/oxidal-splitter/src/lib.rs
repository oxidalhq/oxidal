// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Offline song preparation and timing. The media API owns jobs and the
//! backing player owns the live transport.
//! @see docs/media.md#song-preparation-and-practice-timing

mod mix;
mod practice;
mod tempo;

pub use mix::{MixError, MixRecipe, SplitMode, StemMix, StemRole};
pub use practice::{BeatGrid, PracticeRange};
pub use tempo::{TempoAnalyzer, TempoEstimate};
