// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Offline native TONE3000 adapter spike. See docs/native-tone3000.md.
//! The native feature is explicit; default builds never substitute a simulated engine.
#[cfg(feature = "native")]
mod native;
#[cfg(feature = "native")]
pub use native::{
    AudioPort, Engine, InputMode, KeepAudioOut, NativeError, ProcessingRole, PumpPort, SceneEdit,
    SceneParameter, ScenePreparation, SplitStages, State, engine_info,
};

#[cfg(feature = "native")]
pub mod editor;
#[cfg(feature = "native")]
pub mod factory_voice;
#[cfg(feature = "native")]
pub mod linked_captures;
#[cfg(feature = "native")]
pub mod model_preparation;
pub mod protocol;

#[cfg(feature = "native")]
pub mod working;

pub mod preferences;

#[cfg(feature = "native")]
pub mod midi;
