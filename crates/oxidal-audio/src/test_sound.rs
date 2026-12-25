// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! A short, quiet sound that proves an interface can be heard during setup.
//! It opens the interface itself, so nothing else may be using it.
//! @see docs/audio.md
use crate::AudioProbe;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Peak level: about -18 dBFS, quiet enough for headphones turned up.
#[cfg(any(test, all(target_os = "linux", feature = "alsa")))]
const PEAK: f32 = 0.126;
/// Two notes a fifth apart, A3 then E4, each half a second.
#[cfg(any(test, all(target_os = "linux", feature = "alsa")))]
const NOTES: [f32; 2] = [220.0, 329.63];
#[cfg(any(test, all(target_os = "linux", feature = "alsa")))]
const NOTE_SECONDS: f32 = 0.5;

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TestSound {
    /// An endpoint listed by audio discovery.
    pub endpoint: String,
}

/// Settings the interface accepted, ready for a playback session.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TestSoundResult {
    /// Absent when the interface has no input.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input: Option<AudioProbe>,
    pub output: AudioProbe,
}

/// The whole sound as one mono signal. It starts and ends at silence.
#[cfg(any(test, all(target_os = "linux", feature = "alsa")))]
pub(crate) fn samples(sample_rate: u32) -> Vec<f32> {
    let rate = sample_rate as f32;
    let length = (rate * NOTE_SECONDS) as usize;
    let edge = (rate * 0.01).max(1.0);
    NOTES
        .iter()
        .flat_map(|frequency| {
            (0..length).map(move |i| {
                let time = i as f32 / rate;
                let attack = (i as f32 / edge).min(1.0);
                let release = ((length - 1 - i) as f32 / edge).min(1.0);
                let decay = (-5.0 * time).exp();
                PEAK * attack * release * decay * (std::f32::consts::TAU * frequency * time).sin()
            })
        })
        .collect()
}

/// Plays the test sound once and returns settings the interface accepts.
pub fn play(request: &TestSound) -> Result<TestSoundResult, String> {
    if request.endpoint.is_empty() || request.endpoint.len() > 160 {
        return Err("Invalid audio interface".into());
    }
    #[cfg(all(target_os = "linux", feature = "alsa"))]
    return crate::linux::test_sound(&request.endpoint);
    #[cfg(not(all(target_os = "linux", feature = "alsa")))]
    Err("The test sound needs a Linux build with audio support".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stays_quiet_and_has_no_clicks() {
        for rate in [44_100, 48_000, 96_000] {
            let sound = samples(rate);
            assert_eq!(sound.len(), rate as usize);
            let peak = sound.iter().fold(0.0_f32, |a, b| a.max(b.abs()));
            assert!((0.06..=PEAK).contains(&peak), "{peak}");
            assert_eq!(sound[0], 0.0);
            assert_eq!(*sound.last().unwrap(), 0.0);
            // No step is larger than the louder note's own steepest slope.
            let steepest = PEAK * std::f32::consts::TAU * NOTES[1] / rate as f32 * 1.1;
            assert!(sound.windows(2).all(|w| (w[1] - w[0]).abs() <= steepest));
        }
    }

    #[test]
    fn refuses_a_missing_interface() {
        assert!(
            play(&TestSound {
                endpoint: String::new()
            })
            .is_err()
        );
    }
}
