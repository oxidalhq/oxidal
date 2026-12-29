// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Owned native/LV2 graph preparation and isolated experimental rig worker.
//! Construction, routing and controls require the existing single DSP owner.
#[cfg(feature = "native")]
mod prepared;
#[cfg(feature = "native")]
pub use prepared::{PreparedRig, Processor};

#[cfg(feature = "native")]
mod ports;
#[cfg(feature = "native")]
pub use ports::PreparedPorts;

#[cfg(feature = "native")]
mod loading;
#[cfg(feature = "native")]
mod lv2_state;
#[cfg(feature = "native")]
mod partition;
#[cfg(feature = "native")]
mod timings;

pub mod measurement;
#[cfg(any(feature = "native", test))]
mod morph;
pub mod performance;
pub mod protocol;
#[cfg(feature = "native")]
mod session;
#[cfg(feature = "native")]
pub use session::Session;
#[cfg(feature = "native")]
pub use session::authoring::origin as native_working_origin;
#[cfg(feature = "native")]
mod resident;
#[cfg(feature = "native")]
pub use resident::ResidentSet;
#[cfg(feature = "native")]
#[allow(unsafe_code)]
pub mod render;
#[cfg(feature = "native")]
mod saving;
#[cfg(feature = "native")]
pub use saving::{
    copy_playing, prepare_native_edit, save_named_version, save_revision, save_revision_with_models,
};

/// Codec baseline for the pinned adapter sources. It is not a binary signature
/// or a claim that every upstream field/setting has passed fidelity qualification.
/// Installed library identity remains the build/image qualification's responsibility.
pub fn native_profile_id() -> Result<String, String> {
    let pins: serde_json::Value =
        serde_json::from_str(include_str!("../../../native/tone3000/sources.json"))
            .map_err(|_| "Invalid native source pins")?;
    let revision = pins["tone3000"]["revision"]
        .as_str()
        .ok_or("Missing native revision")?;
    Ok(format!("tone3000-plugin:{revision}"))
}

/// TONE3000 revisions that earlier Oxidal builds pinned and wrote into saved
/// rigs. TONE3000 v0.0.14 reads their preset state unchanged: before the
/// Pitch Mix update (`ab5e5ae`) and the last pin before v0.0.14 (`929a400`).
pub const EARLIER_NATIVE_PROFILES: [&str; 2] = [
    "tone3000-plugin:ab5e5ae4388753184687d67816815aa481f2cea9",
    "tone3000-plugin:929a400d7d6baf363f9fa647dbf75204371aef81",
];

/// Whether a saved rig's TONE3000 profile can be played by this build.
pub fn native_profile_supported(profile: &str) -> Result<bool, String> {
    Ok(profile == native_profile_id()? || EARLIER_NATIVE_PROFILES.contains(&profile))
}

#[cfg(test)]
mod profile_tests {
    use super::*;

    #[test]
    fn rigs_saved_by_earlier_pins_stay_playable() {
        let current = native_profile_id().unwrap();
        assert!(native_profile_supported(&current).unwrap());
        for earlier in EARLIER_NATIVE_PROFILES {
            assert_ne!(earlier, current);
            assert!(native_profile_supported(earlier).unwrap());
        }
        assert!(!native_profile_supported("tone3000-plugin:unsupported").unwrap());
    }
}
