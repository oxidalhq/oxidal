// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Plan which processing choices to try, and judge each measured trial. Nothing
//! here loads a rig or opens an audio device. @see docs/performance.md
use super::{InstanceProcessing, RigProcessing};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
#[schemars(rename = "OptimiseStrategy")]
pub enum Strategy {
    /// Keep every tone setting and only try larger buffers.
    PreserveTone,
    /// Lower rates first, then weigh a larger buffer against Lite.
    Balanced,
    /// Stay at the target buffer.
    LowLatency,
}

/// Settings that the plan must leave alone across the whole rig.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
#[schemars(rename = "OptimiseLocks")]
pub struct Locks {
    pub buffer: bool,
    pub size: bool,
    pub rate: bool,
}

/// What a whole native instance is running now. List all of them, including
/// those with nothing to adjust, so a rig-wide choice cannot reach one unseen.
/// Leave out amp/cab partitions, which ignore these choices.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LoadedInstance {
    pub id: String,
    /// 2, 4 or 8. `None` when oversampling is off or could not be read.
    pub oversampling: Option<u8>,
    /// Requested size of each adjustable NAM block, by block id.
    pub blocks: BTreeMap<String, f32>,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "OptimiseCandidate")]
pub struct Candidate {
    pub frames: u16,
    pub processing: RigProcessing,
}

/// Only the values that differ from the loaded rig.
type Changes = BTreeMap<String, InstanceProcessing>;

/// Trials in the order to run them. When the target is supported, the first one
/// is the unmodified `current`. Without it, only larger buffers are suggested.
pub fn candidates(
    current: &RigProcessing,
    instances: &[LoadedInstance],
    target_frames: u16,
    supported_frames: &[u16],
    strategy: Strategy,
    locks: Locks,
) -> Vec<Candidate> {
    let sizes: BTreeSet<u16> = supported_frames
        .iter()
        .copied()
        .filter(|frames| (16..=2048).contains(frames))
        .collect();
    let has_target = sizes.contains(&target_frames);
    let stay = locks.buffer || strategy == Strategy::LowLatency;
    let larger: Vec<u16> = sizes
        .into_iter()
        .filter(|frames| !stay && *frames > target_frames)
        .collect();

    let mut steps = Vec::new();
    if has_target {
        steps.push((target_frames, Changes::new()));
    }
    if !has_target || strategy == Strategy::PreserveTone {
        steps.extend(larger.iter().map(|frames| (*frames, Changes::new())));
    } else {
        let lower = |rate, lite| lower(current, instances, locks, rate, lite);
        let (full, lite) = (lower(2, false), lower(2, true));
        steps.push((target_frames, lower(4, false)));
        steps.push((target_frames, full.clone()));
        steps.extend(larger.first().map(|frames| (*frames, full.clone())));
        steps.push((target_frames, lite.clone()));
        for frames in larger {
            steps.push((frames, full.clone()));
            steps.push((frames, lite.clone()));
        }
    }

    let mut plan = Vec::with_capacity(steps.len());
    for (index, (frames, changes)) in steps.iter().enumerate() {
        if steps[..index].contains(&steps[index]) {
            continue;
        }
        let mut processing = apply(current, instances, changes.clone());
        let baseline = has_target && index == 0;
        if !baseline && !locks.buffer {
            processing.target_frames = Some(*frames);
        }
        plan.push(Candidate {
            frames: *frames,
            processing,
        });
    }
    plan
}

/// Exceptions count only while the overrides are on.
fn exception<'a>(current: &'a RigProcessing, id: &str) -> Option<&'a InstanceProcessing> {
    current.instances.get(id).filter(|_| current.enabled)
}

fn has_rate(row: Option<&InstanceProcessing>) -> bool {
    row.is_some_and(|row| row.oversampling.is_some())
}

fn known_rate(instance: &LoadedInstance) -> Option<u8> {
    instance
        .oversampling
        .filter(|rate| matches!(rate, 2 | 4 | 8))
}

fn lower(
    current: &RigProcessing,
    instances: &[LoadedInstance],
    locks: Locks,
    rate: u8,
    lite: bool,
) -> Changes {
    let mut changes = Changes::new();
    for instance in instances {
        let row = exception(current, &instance.id);
        let mut change = InstanceProcessing::default();
        if !locks.rate && !has_rate(row) && known_rate(instance).is_some_and(|r| r > rate) {
            change.oversampling = Some(rate);
        }
        if lite && !locks.size {
            for (id, size) in &instance.blocks {
                if *size > 0.0 && !row.is_some_and(|row| row.blocks.contains_key(id)) {
                    change.blocks.insert(id.clone(), 0.0);
                }
            }
        }
        if change != InstanceProcessing::default() {
            changes.insert(instance.id.clone(), change);
        }
    }
    changes
}

/// Prefer one rig-wide value. Write exceptions instead when a rig-wide value
/// could raise a rate, switch oversampling on or reach an unknown block.
fn apply(
    current: &RigProcessing,
    instances: &[LoadedInstance],
    mut changes: Changes,
) -> RigProcessing {
    if changes.is_empty() {
        return current.clone();
    }
    let mut next = if current.enabled {
        current.clone()
    } else {
        // Switching the overrides on must not revive the remembered choices.
        RigProcessing {
            enabled: true,
            target_frames: current.target_frames,
            ..Default::default()
        }
    };
    if let Some(rate) = changes.values().find_map(|c| c.oversampling)
        && instances.iter().all(|i| {
            has_rate(exception(current, &i.id)) || known_rate(i).is_some_and(|r| r >= rate)
        })
    {
        next.oversampling = Some(rate);
        changes.values_mut().for_each(|c| c.oversampling = None);
    }
    if changes.values().any(|c| !c.blocks.is_empty())
        && instances.iter().all(|i| !i.blocks.is_empty())
    {
        next.nam_size = Some(0.0);
        changes.values_mut().for_each(|c| c.blocks.clear());
    }
    changes.retain(|_, change| *change != InstanceProcessing::default());
    for (id, change) in changes {
        let row = next.instances.entry(id).or_default();
        row.oversampling = change.oversampling.or(row.oversampling);
        row.blocks.extend(change.blocks);
    }
    next
}

/// Counts for one trial only, not worker lifetime totals. `None` means that the
/// value was not measured and never counts as zero.
#[derive(Debug, Clone, Copy, Default, PartialEq, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "OptimiseMeasurement")]
pub struct Measurement {
    pub started: bool,
    pub xruns: Option<u64>,
    pub late_blocks: Option<u64>,
    pub invalid_samples: Option<u64>,
    pub clipped_samples: Option<u64>,
    pub failed_transitions: Option<u64>,
    pub process_us_p95: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
#[schemars(rename = "OptimiseIssue")]
pub enum Issue {
    StartupFailed,
    InvalidSamples,
    Clipping,
    FailedTransitions,
    MissingMeasurements,
    Xruns,
    LateBlocks,
    /// The p95 processing time reached 80% of the period.
    HighLoad,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
#[schemars(rename = "OptimiseOutcome")]
pub enum Outcome {
    Passed,
    /// Too much work for the period. A cheaper candidate may pass.
    Overloaded,
    /// Measure again before deciding.
    Incomplete,
    /// Structural: this is not evidence of processing load.
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "OptimiseVerdict")]
pub struct Verdict {
    pub outcome: Outcome,
    pub issues: Vec<Issue>,
}

/// Judge a trial against the rate and period that the device negotiated.
pub fn verdict(measured: &Measurement, sample_rate: u32, frames: u16) -> Verdict {
    if !measured.started {
        return Verdict {
            outcome: Outcome::Failed,
            issues: vec![Issue::StartupFailed],
        };
    }
    let found = |count: Option<u64>| count.is_some_and(|n| n > 0);
    // The meter reports a p95 of zero until it has timed a block.
    let p95 = measured
        .process_us_p95
        .filter(|v| v.is_finite() && *v > 0.0 && sample_rate > 0 && frames > 0);
    let missing = p95.is_none()
        || [
            measured.xruns,
            measured.late_blocks,
            measured.invalid_samples,
            measured.clipped_samples,
            measured.failed_transitions,
        ]
        .contains(&None);
    // p95 >= 0.8 * frames / rate, without rounding the period first.
    let high_load =
        p95.is_some_and(|v| v * f64::from(sample_rate) >= f64::from(frames) * 800_000.0);
    let mut outcome = Outcome::Passed;
    let mut issues = Vec::new();
    // Ordered by priority: the first issue found decides the outcome.
    for (present, issue, result) in [
        (
            found(measured.invalid_samples),
            Issue::InvalidSamples,
            Outcome::Failed,
        ),
        (
            found(measured.clipped_samples),
            Issue::Clipping,
            Outcome::Failed,
        ),
        (
            found(measured.failed_transitions),
            Issue::FailedTransitions,
            Outcome::Failed,
        ),
        (missing, Issue::MissingMeasurements, Outcome::Incomplete),
        (found(measured.xruns), Issue::Xruns, Outcome::Overloaded),
        (
            found(measured.late_blocks),
            Issue::LateBlocks,
            Outcome::Overloaded,
        ),
        (high_load, Issue::HighLoad, Outcome::Overloaded),
    ] {
        if present {
            if issues.is_empty() {
                outcome = result;
            }
            issues.push(issue);
        }
    }
    Verdict { outcome, issues }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZES: [u16; 6] = [128, 64, 64, 8, 4096, 96];

    fn loaded(id: &str, oversampling: Option<u8>, blocks: &[(&str, f32)]) -> LoadedInstance {
        LoadedInstance {
            id: id.into(),
            oversampling,
            blocks: blocks.iter().map(|(id, v)| ((*id).into(), *v)).collect(),
        }
    }

    fn plan(
        current: &RigProcessing,
        rig: &[LoadedInstance],
        strategy: Strategy,
        locks: Locks,
    ) -> Vec<Candidate> {
        candidates(current, rig, 64, &SIZES, strategy, locks)
    }

    fn rig_values(plan: &[Candidate]) -> Vec<(u16, Option<u8>, Option<f32>)> {
        plan.iter()
            .map(|c| (c.frames, c.processing.oversampling, c.processing.nam_size))
            .collect()
    }

    #[test]
    fn strategies_order_their_trials() {
        let current = RigProcessing::default();
        let rig = [
            loaded("a", Some(8), &[("drive", 1.0)]),
            loaded("b", Some(8), &[("lead", 0.5)]),
        ];
        let lite = Some(0.0);
        let balanced = plan(&current, &rig, Strategy::Balanced, Locks::default());
        assert_eq!(balanced[0].processing, current);
        assert_eq!(
            rig_values(&balanced),
            [
                (64, None, None),
                (64, Some(4), None),
                (64, Some(2), None),
                (96, Some(2), None),
                (64, Some(2), lite),
                (96, Some(2), lite),
                (128, Some(2), None),
                (128, Some(2), lite),
            ]
        );
        for c in &balanced[1..] {
            assert!(c.processing.enabled && c.processing.instances.is_empty());
            assert_eq!(c.processing.target_frames, Some(c.frames));
        }
        let low = plan(&current, &rig, Strategy::LowLatency, Locks::default());
        assert_eq!(
            rig_values(&low),
            [
                (64, None, None),
                (64, Some(4), None),
                (64, Some(2), None),
                (64, Some(2), lite),
            ]
        );
        let preserve = plan(&current, &rig, Strategy::PreserveTone, Locks::default());
        assert_eq!(
            rig_values(&preserve),
            [(64, None, None), (96, None, None), (128, None, None)]
        );
        assert!(preserve.iter().all(|c| !c.processing.enabled));
        let json = serde_json::to_string(&balanced).unwrap();
        assert_eq!(
            serde_json::from_str::<Vec<Candidate>>(&json).unwrap(),
            balanced
        );
    }

    #[test]
    fn locks_and_unavailable_targets_limit_the_plan() {
        let current = RigProcessing {
            target_frames: Some(48),
            ..Default::default()
        };
        let rig = [loaded("a", Some(8), &[("drive", 1.0)])];
        let locks = |buffer, size, rate| Locks { buffer, size, rate };
        let balanced = |locks| plan(&current, &rig, Strategy::Balanced, locks);
        let buffer = balanced(locks(true, false, false));
        assert_eq!(buffer.len(), 4);
        assert!(
            buffer
                .iter()
                .all(|c| c.frames == 64 && c.processing.target_frames == Some(48))
        );
        let size = balanced(locks(false, true, false));
        assert!(size.iter().all(|c| c.processing.nam_size.is_none()));
        let rate = balanced(locks(false, false, true));
        assert!(rate.iter().all(|c| c.processing.oversampling.is_none()));
        assert_eq!(
            balanced(locks(true, true, true)),
            [Candidate {
                frames: 64,
                processing: current.clone()
            }]
        );
        let missing = |strategy, locks| candidates(&current, &rig, 80, &SIZES, strategy, locks);
        assert_eq!(
            rig_values(&missing(Strategy::Balanced, Locks::default())),
            [(96, None, None), (128, None, None)]
        );
        assert!(missing(Strategy::LowLatency, Locks::default()).is_empty());
        assert!(missing(Strategy::PreserveTone, locks(true, false, false)).is_empty());
    }

    #[test]
    fn exceptions_off_and_unknown_values_stay_put() {
        let current = RigProcessing {
            enabled: true,
            instances: BTreeMap::from([(
                "a".into(),
                InstanceProcessing {
                    oversampling: Some(8),
                    blocks: BTreeMap::from([("drive".into(), 1.0)]),
                },
            )]),
            ..Default::default()
        };
        let rig = [
            loaded("a", Some(8), &[("drive", 1.0), ("lead", 1.0)]),
            loaded("off", None, &[]),
            loaded("low", Some(2), &[("clean", 0.0)]),
            loaded("high", Some(8), &[("clean", 0.5)]),
        ];
        let plan = plan(&current, &rig, Strategy::LowLatency, Locks::default());
        assert_eq!(plan.len(), 4);
        for c in &plan {
            let p = &c.processing;
            assert!(p.oversampling.is_none() && p.nam_size.is_none());
            assert_eq!(p.instances["a"].oversampling, Some(8));
            assert_eq!(p.instances["a"].blocks["drive"], 1.0);
            assert!(!p.instances.contains_key("off") && !p.instances.contains_key("low"));
        }
        let last = &plan[3].processing.instances;
        assert_eq!(last["a"].blocks["lead"], 0.0);
        assert_eq!(last["high"].oversampling, Some(2));
        assert_eq!(last["high"].blocks["clean"], 0.0);
    }

    #[test]
    fn remembered_choices_stay_off() {
        let current = RigProcessing {
            nam_size: Some(1.0),
            oversampling: Some(8),
            instances: BTreeMap::from([(
                "a".into(),
                InstanceProcessing {
                    oversampling: Some(8),
                    ..Default::default()
                },
            )]),
            ..Default::default()
        };
        let rig = [loaded("a", Some(4), &[("drive", 0.5)])];
        let plan = plan(&current, &rig, Strategy::LowLatency, Locks::default());
        // The 4x trial matches the loaded rig, so it is not repeated.
        assert_eq!(plan.len(), 3);
        assert_eq!(plan[0].processing, current);
        assert_eq!(
            plan[1].processing,
            RigProcessing {
                enabled: true,
                oversampling: Some(2),
                target_frames: Some(64),
                ..Default::default()
            }
        );
    }

    #[test]
    fn verdicts_separate_load_from_other_failures() {
        let clean = Measurement {
            started: true,
            xruns: Some(0),
            late_blocks: Some(0),
            invalid_samples: Some(0),
            clipped_samples: Some(0),
            failed_transitions: Some(0),
            process_us_p95: Some(799.9),
        };
        // 48 frames at 48 kHz last 1,000 microseconds.
        let judge = |m: Measurement| {
            let v = verdict(&m, 48_000, 48);
            (v.outcome, v.issues)
        };
        assert_eq!(judge(clean), (Outcome::Passed, vec![]));
        let one = Some(1);
        for (measured, outcome, issue) in [
            (
                Measurement::default(),
                Outcome::Failed,
                Issue::StartupFailed,
            ),
            (
                Measurement {
                    invalid_samples: one,
                    ..clean
                },
                Outcome::Failed,
                Issue::InvalidSamples,
            ),
            (
                Measurement {
                    clipped_samples: one,
                    ..clean
                },
                Outcome::Failed,
                Issue::Clipping,
            ),
            (
                Measurement {
                    failed_transitions: one,
                    ..clean
                },
                Outcome::Failed,
                Issue::FailedTransitions,
            ),
            (
                Measurement {
                    xruns: None,
                    ..clean
                },
                Outcome::Incomplete,
                Issue::MissingMeasurements,
            ),
            (
                Measurement {
                    process_us_p95: Some(f64::NAN),
                    ..clean
                },
                Outcome::Incomplete,
                Issue::MissingMeasurements,
            ),
            (
                Measurement {
                    xruns: one,
                    ..clean
                },
                Outcome::Overloaded,
                Issue::Xruns,
            ),
            (
                Measurement {
                    late_blocks: one,
                    ..clean
                },
                Outcome::Overloaded,
                Issue::LateBlocks,
            ),
            (
                Measurement {
                    process_us_p95: Some(800.0),
                    ..clean
                },
                Outcome::Overloaded,
                Issue::HighLoad,
            ),
        ] {
            assert_eq!(judge(measured), (outcome, vec![issue]));
        }
        assert_eq!(
            judge(Measurement {
                clipped_samples: one,
                xruns: one,
                ..clean
            }),
            (Outcome::Failed, vec![Issue::Clipping, Issue::Xruns])
        );
        assert_eq!(verdict(&clean, 0, 48).outcome, Outcome::Incomplete);
    }
}
