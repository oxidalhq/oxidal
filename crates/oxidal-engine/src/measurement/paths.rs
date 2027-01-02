// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Compares the paths of a split where they join: how loud each one is, how
//! much later it arrives than the first and whether it is upside down. Two
//! captures of one amp can be mirror images, and then they cancel.
//! @see docs/interface.md
use super::sound_check::Frame;
use serde::{Deserialize, Serialize};

/// Two amps further apart than this are not one sound any more.
const SEARCH_MS: f64 = 2.0;
/// Below this likeness a delay or a flip would be a guess.
pub const ALIKE: f64 = 0.5;

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Paths {
    pub request: super::Request,
    pub recall: crate::protocol::Recall,
    /// The merges that join the left and the right sides of the split.
    pub left: String,
    pub right: String,
}

/// One path before its level, pan, polarity and saved delay.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PathReading {
    /// Loudness in LUFS. None when the path makes no sound.
    pub lufs: Option<f32>,
    /// How much later it arrives than path 1, in milliseconds. Below 0 is earlier.
    pub later_ms: f64,
    /// It moves the other way than path 1.
    pub inverted: bool,
    /// How alike it is to path 1 once both are lined up, from 0 to 1.
    pub alike: f64,
}

/// How `b` fits `a`: (frames that `b` is late, likeness from -1 to 1).
pub fn fit(a: &[Frame], b: &[Frame], most: usize) -> (i64, f64) {
    let frames = a.len().min(b.len());
    if frames <= 2 * most {
        return (0, 0.0);
    }
    // Every shift is judged on the same part of `a`.
    let middle = most..frames - most;
    let power = |sound: &[Frame]| -> f64 {
        sound
            .iter()
            .map(|[l, r]| f64::from(*l).powi(2) + f64::from(*r).powi(2))
            .sum()
    };
    let loud = power(&a[middle.clone()]);
    let mut best = (0, 0.0f64);
    // From the smallest shift outwards, so that a tie keeps the smaller one.
    for step in 0..=2 * most as i64 {
        let shift = if step % 2 == 0 {
            step / 2
        } else {
            -(step + 1) / 2
        };
        let start = (middle.start as i64 + shift) as usize;
        let other = &b[start..start + middle.len()];
        let both = (loud * power(other)).sqrt();
        if both <= 1e-12 {
            continue;
        }
        let sum: f64 = a[middle.clone()]
            .iter()
            .zip(other)
            .map(|(a, b)| f64::from(a[0] * b[0]) + f64::from(a[1] * b[1]))
            .sum();
        if (sum / both).abs() > best.1.abs() + 1e-9 {
            best = (shift, sum / both);
        }
    }
    best
}

/// Compares every path with the first one.
pub fn compare(paths: &[Vec<Frame>], lufs: &[Option<f32>], rate: u32) -> Vec<PathReading> {
    let most = (SEARCH_MS * 0.001 * f64::from(rate)).round() as usize;
    paths
        .iter()
        .zip(lufs)
        .enumerate()
        .map(|(index, (path, lufs))| {
            let (shift, likeness) = match index {
                0 => (0, 1.0),
                _ => fit(&paths[0], path, most),
            };
            PathReading {
                lufs: *lufs,
                later_ms: shift as f64 * 1000.0 / f64::from(rate),
                inverted: likeness < 0.0,
                alike: likeness.abs().min(1.0),
            }
        })
        .collect()
}

/// Plays the reference phrase through the live settings and reads each path.
/// @see docs/audio.md#even-out
#[cfg(feature = "native")]
pub fn measure(root: &std::path::Path, paths: Paths) -> Result<Vec<PathReading>, String> {
    use oxidal_audio::tools::{HostLevels, HostSignal, HostUtility};
    let Paths {
        request,
        recall,
        left,
        right,
    } = paths;
    let rate = request.stream.input.sample_rate;
    let peak_db = request.peak_db;
    let levels = HostLevels {
        mono: false,
        ..request.stream.levels
    };
    let meter = || {
        let mut meter = HostSignal::new(rate, false, levels);
        meter.command(HostUtility::Reference {
            enabled: true,
            peak_db,
        });
        meter
    };
    let mut heard: Vec<Vec<Frame>> = Vec::new();
    let mut meters = Vec::new();
    let mut lead = Vec::new();
    let mut failed = None;
    let mut watch = |rig: &mut crate::ResidentSet| {
        let graph = &rig.active_mut().graph;
        let (Some(l), Some(r)) = (graph.arriving(&left), graph.arriving(&right)) else {
            failed = Some("These paths are no longer in the rig");
            return;
        };
        if l.len() != r.len() {
            failed = Some("The sides of this split have different paths");
            return;
        }
        if heard.is_empty() {
            heard.resize_with(l.len(), Vec::new);
            meters.extend(l.iter().map(|_| meter()));
            lead.extend(l.iter().zip(&r).map(|(l, r)| l.1.max(r.1)));
        }
        for (index, (l, r)) in l.iter().zip(&r).enumerate() {
            heard[index].extend(l.0.iter().zip(r.0).map(|(l, r)| [*l, *r]));
            // The meter silences what it has read.
            let (mut l, mut r) = (l.0.to_vec(), r.0.to_vec());
            meters[index].output(&mut l, &mut r);
        }
    };
    // The whole rig can be silent while its paths are not: they cancel.
    let whole = super::render(
        root,
        request,
        None,
        Some(recall),
        None,
        None,
        Some(&mut watch),
    );
    if let Some(reason) = failed {
        return Err(reason.into());
    }
    if heard.is_empty() {
        whole?;
        return Err("These paths made no sound".into());
    }
    let settle = rate as usize;
    for (path, lead) in heard.iter_mut().zip(&lead) {
        // What the engine already holds back counts as arriving later.
        path.splice(0..0, std::iter::repeat_n([0.0; 2], *lead));
        path.drain(..settle.min(path.len()));
    }
    let lufs: Vec<_> = meters
        .iter()
        .map(|meter| {
            let reading = meter.state().reference?;
            reading.lufs.filter(|v| v.is_finite() && *v > -70.0)
        })
        .collect();
    Ok(compare(&heard, &lufs, rate))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn riff() -> Vec<Frame> {
        super::super::sound_check::strings(48_000, 3.0, 0.8)
            .into_iter()
            .map(|x| [x, x])
            .collect()
    }
    fn later(sound: &[Frame], frames: usize, gain: f32) -> Vec<Frame> {
        std::iter::repeat_n([0.0; 2], frames)
            .chain(sound.iter().map(|[l, r]| [l * gain, r * gain]))
            .take(sound.len())
            .collect()
    }

    #[test]
    fn finds_a_late_path_and_one_that_is_upside_down() {
        let first = riff();
        let paths = [
            first.clone(),
            later(&first, 7, -0.4),
            later(&first, 31, 2.0),
        ];
        let found = compare(&paths, &[Some(-20.0), Some(-28.0), Some(-14.0)], 48_000);
        assert_eq!((found[0].later_ms, found[0].inverted), (0.0, false));
        assert!((found[1].later_ms - 7.0 / 48.0).abs() < 1e-9, "{found:?}");
        assert!(found[1].inverted && found[1].alike > 0.99, "{found:?}");
        assert!((found[2].later_ms - 31.0 / 48.0).abs() < 1e-9, "{found:?}");
        assert!(!found[2].inverted && found[2].alike > 0.99, "{found:?}");
        // Seen from the late path, the first one is early.
        let back = compare(&[paths[1].clone(), first], &[None, None], 48_000);
        assert!((back[1].later_ms + 7.0 / 48.0).abs() < 1e-9, "{back:?}");
    }

    #[test]
    fn says_when_two_paths_have_nothing_in_common() {
        let first = riff();
        let mut seed = 7u32;
        let noise: Vec<Frame> = first
            .iter()
            .map(|_| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                [(seed >> 16) as f32 / 65_536.0 - 0.5; 2]
            })
            .collect();
        let silent = vec![[0.0; 2]; first.len()];
        let found = compare(
            &[first, noise, silent],
            &[Some(-20.0), Some(-20.0), None],
            48_000,
        );
        assert!(found[1].alike < ALIKE && found[2].alike == 0.0, "{found:?}");
    }
}
