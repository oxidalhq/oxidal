// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Plays saved presets through a recording and changes scenes or presets at
//! exact moments, as a player would during a song. Nothing opens an audio
//! device. The result is the sound itself, for `sound_check` to judge.
//! @see docs/audio-tests.md
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Long enough for every change between eight scenes, at two seconds each.
const LONGEST_SECONDS: usize = 150;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Take {
    pub stream: Box<oxidal_audio::StreamConfig>,
    /// The first one plays. The others are ready beside it, as in the bank.
    pub revisions: Vec<String>,
    /// The scene that the first preset opens with.
    pub scene: Option<String>,
    /// Mono float32 at the rate of the stream, without a header.
    pub input: PathBuf,
    #[serde(default)]
    pub steps: Vec<Step>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Step {
    /// Applied before the first block that starts here or later.
    pub at_frame: usize,
    pub change: Change,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Change {
    Scene {
        scene: String,
    },
    Preset {
        revision: String,
        scene: Option<String>,
        fade_frames: u32,
    },
}
/// The frame at which a step was really applied, or why it was refused.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Applied {
    pub at_frame: usize,
    pub error: Option<String>,
}

impl Take {
    pub fn validate(&self) -> Result<(), String> {
        self.stream.validate()?;
        if self.revisions.is_empty() || self.revisions.len() > 32 {
            return Err("Choose 1 to 32 presets".into());
        }
        if self.steps.windows(2).any(|w| w[0].at_frame > w[1].at_frame) {
            return Err("Put the steps in the order that they happen".into());
        }
        Ok(())
    }
}

/// Reads the recording, and refuses one that would run for too long.
pub fn read(path: &Path, rate: u32) -> Result<Vec<f32>, String> {
    let length = std::fs::metadata(path).map_err(|e| e.to_string())?.len() as usize;
    if length == 0 || !length.is_multiple_of(4) || length / 4 > LONGEST_SECONDS * rate as usize {
        return Err(format!(
            "The recording must be mono float32 of up to {LONGEST_SECONDS} seconds"
        ));
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    let samples: Vec<f32> = bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| f32::from_le_bytes(*b))
        .collect();
    if samples.iter().any(|x| !x.is_finite()) {
        return Err("The recording is not valid audio".into());
    }
    Ok(samples)
}

#[cfg(feature = "native")]
pub fn play(root: &Path, take: &Take) -> Result<(Vec<Applied>, Vec<[f32; 2]>), String> {
    use crate::protocol::{PreparedRecall, SceneCommand, StartRig, SwitchCommand};
    take.validate()?;
    let input = read(&take.input, take.stream.input.sample_rate)?;
    let frames = take.stream.input.period_frames as usize;
    let world = oxidal_lv2::World::discover().map_err(|e| e.to_string())?;
    let store = oxidal_presets::BundleStore::new(root.join("bundles"));
    let settings = StartRig {
        active_position: 0,
        revision: take.revisions[0].clone(),
        stream: (*take.stream).clone(),
        recall: None,
        prepared: take.revisions[1..]
            .iter()
            .map(|revision| PreparedRecall {
                revision: revision.clone(),
                recall: None,
            })
            .collect(),
        midi: None,
    };
    let mut rig = crate::ResidentSet::new_with_models(
        &store,
        &world,
        &settings,
        crate::protocol::BUFFER_BUDGET,
        Some(root),
    )?;
    if let Some(scene) = &take.scene {
        rig.active_mut().prepare_initial_scene(scene.clone())?;
    }
    let change = |rig: &mut crate::ResidentSet, change: &Change| {
        let now = rig.active_mut().snapshot();
        match change {
            Change::Scene { scene } => rig.active_mut().select_scene(SceneCommand {
                session: now.session,
                expected_revision: now.revision,
                scene: scene.clone(),
                release_ms: None,
                native_bypass_preview: None,
            }),
            Change::Preset {
                revision,
                scene,
                fade_frames,
            } => rig.switch_with_scene(
                SwitchCommand {
                    session: now.session,
                    expected_revision: now.revision,
                    revision: revision.clone(),
                    fade_frames: *fade_frames,
                },
                scene.clone(),
            ),
        }
    };
    let (mut applied, mut sound) = (Vec::new(), Vec::with_capacity(input.len()));
    let mut steps = take.steps.iter().peekable();
    // The player's worker does this every 5 ms too. Doing it after each block
    // waits longer than the sound takes to work out.
    let housekeeping = (take.stream.input.sample_rate as usize / 200 / frames).max(1);
    let [mut dry, mut left, mut right] = [0; 3].map(|_| vec![0.0; frames]);
    for (index, block) in input.chunks(frames).enumerate() {
        let at_frame = index * frames;
        while let Some(step) = steps.next_if(|s| s.at_frame <= at_frame) {
            applied.push(Applied {
                at_frame,
                error: change(&mut rig, &step.change).err(),
            });
        }
        dry.fill(0.0);
        dry[..block.len()].copy_from_slice(block);
        rig.process(&[&dry, &dry], &mut [&mut left, &mut right])?;
        if index % housekeeping == 0 {
            rig.pump()?;
        }
        sound.extend(left.iter().zip(&right).map(|(&l, &r)| [l, r]));
    }
    Ok((applied, sound))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_recording_must_be_whole_finite_samples_of_a_sane_length() {
        let path = std::env::temp_dir().join(format!("oxidal-take-{}", std::process::id()));
        let write = |bytes: &[u8]| std::fs::write(&path, bytes).unwrap();
        write(&0.25f32.to_le_bytes());
        assert_eq!(read(&path, 48000).unwrap(), [0.25]);
        write(&[0, 0, 0]);
        assert!(read(&path, 48000).is_err());
        write(&f32::NAN.to_le_bytes());
        assert!(read(&path, 48000).is_err());
        write(&[0; 4 * 151]);
        assert!(read(&path, 1).is_err());
        write(&[]);
        assert!(read(&path, 48000).is_err());
        std::fs::remove_file(path).unwrap();
    }
}
